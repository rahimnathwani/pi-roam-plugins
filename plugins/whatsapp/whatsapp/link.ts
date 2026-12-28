// One number's live connection to WhatsApp: linking it, keeping it up, what it hears and what it sends.
//
// Baileys reconnects by itself after an outage. Two things are added here: a connection that WhatsApp refuses as too
// old is tried once more as the current version, and one that has been silent for an hour is replaced, because a
// connection can look healthy and no longer deliver messages (WhiskeySockets/Baileys#2491). WhatsApp keeps what was
// sent meanwhile and delivers it to the next connection.
import {
	type AnyMessageContent,
	areJidsSameUser,
	Browsers,
	DisconnectReason,
	defaultReconnectPolicy,
	type GroupMetadata,
	generateMessageIDV2,
	type ReconnectContext,
	type WAMessage,
	WAMessageStubType,
	type WAVersion,
} from "baileys";
import type { FailureReason, NumberStatus, Pairing } from "../contract.ts";
import { MESSAGE_MAX, split } from "./format.ts";
import { type Account, accountOf } from "./inbound.ts";
import type { Login } from "./login.ts";
import { connect, downloadMediaMessage, fetchLatestWaWebVersion } from "./network.ts";

type Socket = ReturnType<typeof connect>;

const SILENCE_MAX_MS = 60 * 60_000;
const SILENCE_CHECK_MS = 5 * 60_000;
/** WhatsApp shows "typing…" for some seconds after each notice of it. */
const TYPING_EVERY_MS = 10_000;
const TYPING_MAX_MS = 6 * 60 * 60_000;
/** How long an answer waits for a connection that is down. */
const SEND_WAIT_MS = 5 * 60_000;
/** How often one message is tried when the connection breaks while it is sent. */
const SEND_TRIES = 3;
const GROUPS_RETRY_MS = [1_000, 10_000, 60_000, 5 * 60_000];
const PAUSE_BETWEEN_PARTS_MS = 600;
/** WhatsApp's answer to a client version it no longer takes. */
const OUTDATED = 405;
const SEEN_MAX = 2_000;
/** Finding WhatsApp's current version is tried again when it last was this long ago. */
const REFRESH_AFTER_MS = 6 * 60 * 60_000;
const DOWNLOAD_MAX_MS = 3 * 60_000;

export interface LinkEvents {
	status(status: NumberStatus): void;
	pairing(pairing: Pairing): void;
	/** The number is linked: its login is worth keeping from now on. */
	linked(): Promise<void>;
	/** The connection ended for good. */
	ended(reason: FailureReason): Promise<void>;
	message(message: WAMessage): void;
	/** The groups the number is in, by address, with their names. Unless `complete`, there may be others. */
	groups(groups: ReadonlyMap<string, string>, complete: boolean): Promise<void>;
	/** The number is no longer in `group`. */
	left(group: string): Promise<void>;
	report(what: string, error: unknown): void;
}

export interface LinkOptions {
	/** Given to link a number that isn't yet: with a QR code, or with a code to type on phone number `phone`. */
	readonly pair?: { readonly phone: string | null };
}

export class Link {
	readonly #login: Login;
	readonly #events: LinkEvents;
	readonly #pair: LinkOptions["pair"];
	#socket: Socket | undefined;
	#version: WAVersion | undefined;
	#refreshedAt = 0;
	#codeShown = false;
	#stopped = false;
	#open = false;
	#wasOpen = false;
	#restricted = false;
	#heardAt = Date.now();
	readonly #watchdog: ReturnType<typeof setInterval>;
	readonly #waiting = new Set<() => void>();
	readonly #groups = new Map<string, GroupMetadata>();
	/** Whether WhatsApp listed them. An empty list is not taken as proof that the number left them all. */
	#groupsKnown: "no" | "empty" | "all" = "no";
	readonly #seen = new Set<string>();
	readonly #typing = new Map<string, ReturnType<typeof setInterval>>();
	readonly #work = new Map<string, Promise<unknown>>();
	readonly #sends = new Map<string, Promise<unknown>>();

	constructor(login: Login, events: LinkEvents, options: LinkOptions = {}) {
		this.#login = login;
		this.#events = events;
		this.#pair = options.pair;
		this.#watchdog = setInterval(() => this.#checkSilence(), SILENCE_CHECK_MS);
		this.#watchdog.unref();
	}

	get stopped(): boolean {
		return this.#stopped;
	}

	get connected(): boolean {
		return this.#open;
	}

	/** The linked account; empty until it is known. */
	get me(): Account {
		const me = this.#login.state.creds.me;
		return accountOf(me?.id, me?.phoneNumber, me?.lid);
	}

	start(): void {
		this.#events.status({ kind: this.#pair ? "linking" : "connecting" });
		this.#connect();
	}

	/** Ends the connection; the login stays valid. */
	async stop(): Promise<void> {
		if (this.#stopped) return;
		this.#stopped = true;
		this.#open = false;
		clearInterval(this.#watchdog);
		for (const chat of [...this.#typing.keys()]) this.stopTyping(chat);
		for (const wake of [...this.#waiting]) wake();
		const socket = this.#socket;
		this.#socket = undefined;
		await socket?.destroy().catch((error) => this.#events.report("closing the connection", error));
	}

	/** Has WhatsApp remove Pi from the number's linked devices, as far as it can be reached, and stops. */
	async unlink(): Promise<void> {
		const socket = this.#socket;
		if (this.#open && socket)
			await socket.logout().catch((error) => this.#events.report("removing the linked device", error));
		await this.stop();
	}

	#connect(): void {
		const { creds, keys } = this.#login.state;
		const socket = connect({
			auth: { creds, keys },
			autoConnect: false,
			browser: Browsers.macOS("Pi Roam"),
			...(this.#version ? { version: this.#version } : {}),
			reconnect: (context) => this.#afterClose(socket, context),
			logger: SILENT,
			// What was said before Pi was linked is none of its business.
			syncFullHistory: false,
			shouldSyncHistoryMessage: () => false,
			// Online here, the phone would stop notifying.
			markOnlineOnConnect: false,
			emitOwnEvents: false,
			// Asking WhatsApp for a group's members at every message gets a number rate-limited.
			cachedGroupMetadata: async (group) => this.#groups.get(group),
		});
		this.#socket = socket;
		this.#heardAt = Date.now();
		const current = () => this.#socket === socket && !this.#stopped;
		const guard = (what: string, work: () => Promise<void> | void) => {
			if (!current()) return;
			void (async () => work())().catch((error) => this.#events.report(what, error));
		};
		socket.ev.on("creds.update", () => {
			// Also after a stop: keys used up in the last exchange must not be used again.
			this.#login.save().catch((error) => this.#events.report("saving the login", error));
		});
		socket.ev.on("connection.update", ({ connection, qr, reachoutTimeLock }) =>
			guard("following the connection", async () => {
				if (reachoutTimeLock) {
					this.#restricted = reachoutTimeLock.isActive === true;
					if (this.#open) this.#sayConnected();
				}
				if (qr) await this.#showPairing(socket, qr);
				if (connection === "close") this.#open = false;
				if (connection === "connecting" && !this.#linking) this.#events.status({ kind: "connecting" });
				if (connection === "open") await this.#opened(socket);
			}),
		);
		socket.ev.on("messages.upsert", ({ messages }) =>
			guard("receiving messages", () => {
				this.#heardAt = Date.now();
				for (const message of messages) if (this.#isNew(message)) this.#events.message(message);
			}),
		);
		socket.ev.on("groups.upsert", (groups) =>
			guard("joining a group", () => {
				for (const group of groups) this.#groups.set(group.id, group);
				return this.#sayGroups();
			}),
		);
		socket.ev.on("groups.update", (updates) =>
			guard("following a group", () => {
				for (const { id, ...changes } of updates) {
					const group = id === undefined ? undefined : this.#groups.get(id);
					if (group) this.#groups.set(group.id, { ...group, ...changes });
				}
				return this.#sayGroups();
			}),
		);
		socket.ev.on("group-participants.update", ({ id, participants, action }) =>
			guard("following a group's members", async () => {
				const me = socket.user;
				const left =
					action === "remove" &&
					participants.some((one) =>
						[one.id, one.lid, one.phoneNumber].some(
							(jid) => areJidsSameUser(jid, me?.id) || areJidsSameUser(jid, me?.lid),
						),
					);
				// A message is encrypted for each member: one missing from this list couldn't read the answers.
				if (left) {
					this.#groups.delete(id);
					await this.#events.left(id);
				} else this.#groups.set(id, await socket.groupMetadata(id));
				await this.#sayGroups();
			}),
		);
		// Rejects for what `#afterClose` already dealt with.
		socket.connect().catch(() => {});
	}

	/** Still being linked, up to the first time the connection opens. */
	get #linking(): boolean {
		return this.#pair !== undefined && !this.#wasOpen;
	}

	/** Whether a phone confirmed the link. `creds.me` doesn't tell: a pairing code sets it before anyone typed it. */
	get #confirmed(): boolean {
		return this.#login.state.creds.account !== undefined;
	}

	async #showPairing(socket: Socket, qr: string): Promise<void> {
		const phone = this.#pair?.phone;
		if (phone == null) {
			this.#codeShown = true;
			this.#events.pairing({ kind: "qr", text: qr });
			return;
		}
		// WhatsApp renews the QR code every few seconds; a code to type is asked for once.
		if (this.#codeShown) return;
		this.#codeShown = true;
		try {
			const code = await socket.requestPairingCode(phone);
			if (this.#socket === socket) this.#events.pairing({ kind: "code", code });
		} catch (error) {
			this.#events.report("asking for a pairing code", error);
			await this.#end("error");
		}
	}

	async #opened(socket: Socket): Promise<void> {
		this.#open = true;
		this.#wasOpen = true;
		this.#heardAt = Date.now();
		this.#events.pairing(null);
		await this.#login.save();
		await this.#events.linked();
		this.#sayConnected();
		for (const wake of [...this.#waiting]) wake();
		await this.#fetchGroups(socket);
	}

	/** Asks for the list of all groups until it comes: without it no group is known by name, or known to be left. */
	async #fetchGroups(socket: Socket): Promise<void> {
		const current = () => this.#socket === socket && this.#open;
		for (let tries = 0; current(); tries++) {
			try {
				const groups = Object.values(await socket.groupFetchAllParticipating());
				if (!current()) return;
				this.#groups.clear();
				for (const group of groups) this.#groups.set(group.id, group);
				this.#groupsKnown = groups.length === 0 ? "empty" : "all";
				return await this.#sayGroups();
			} catch (error) {
				if (!current()) return;
				this.#events.report("listing the groups", error);
				const wait = GROUPS_RETRY_MS[Math.min(tries, GROUPS_RETRY_MS.length - 1)];
				await new Promise<void>((resolve) => void setTimeout(resolve, wait).unref());
			}
		}
	}

	#sayConnected(): void {
		this.#events.status({ kind: "connected", number: this.me.phone ?? "", restricted: this.#restricted });
	}

	async #sayGroups(): Promise<void> {
		if (this.#groupsKnown === "no") return;
		// A community's own entry is no chat, and only its admins write among its announcements.
		const chats = [...this.#groups.values()].filter((group) => !group.isCommunity && !group.isCommunityAnnounce);
		await this.#events.groups(new Map(chats.map((group) => [group.id, group.subject])), this.#groupsKnown === "all");
	}

	/** Baileys asks this after every connection it didn't close itself: how long to wait, or `false` to give up. */
	#afterClose(socket: Socket, context: ReconnectContext): number | false {
		if (this.#socket !== socket || this.#stopped) return false;
		if (context.statusCode === OUTDATED && Date.now() - this.#refreshedAt > REFRESH_AFTER_MS) {
			this.#refreshedAt = Date.now();
			void this.#connectAsCurrentVersion(socket).catch((error) => {
				this.#events.report("finding WhatsApp's current version", error);
				return this.#end("outdated");
			});
			return false;
		}
		const delay =
			context.statusCode === OUTDATED
				? false
				: defaultReconnectPolicy({ ...context, isLoggedIn: context.isLoggedIn && this.#confirmed });
		if (delay === false) void this.#end(this.#reasonOf(context.statusCode));
		return delay;
	}

	async #connectAsCurrentVersion(socket: Socket): Promise<void> {
		const { version, isLatest } = await fetchLatestWaWebVersion({ signal: AbortSignal.timeout(20_000) });
		if (this.#socket !== socket || this.#stopped) return;
		if (!isLatest) return this.#end("outdated");
		this.#version = version;
		await this.#replace(socket);
	}

	async #replace(socket: Socket): Promise<void> {
		this.#socket = undefined;
		this.#open = false;
		await socket.destroy().catch((error) => this.#events.report("closing the connection", error));
		if (!this.#stopped) this.#connect();
	}

	#reasonOf(code: number | undefined): FailureReason {
		switch (code) {
			case DisconnectReason.loggedOut:
				return "logged-out";
			case DisconnectReason.connectionReplaced:
				return "replaced";
			case DisconnectReason.forbidden:
				return "refused";
			case OUTDATED:
				return "outdated";
			default:
				return this.#linking && !this.#confirmed && this.#codeShown ? "expired" : "error";
		}
	}

	async #end(reason: FailureReason): Promise<void> {
		if (this.#stopped) return;
		await this.stop();
		this.#events.pairing(null);
		await this.#events.ended(reason).catch((error) => this.#events.report("ending the connection", error));
	}

	#checkSilence(): void {
		const socket = this.#socket;
		if (!this.#open || !socket || Date.now() - this.#heardAt < SILENCE_MAX_MS) return;
		void this.#replace(socket);
	}

	/** WhatsApp may deliver a message again after a reconnect. */
	#isNew({ key, message, messageStubType }: WAMessage): boolean {
		// One that couldn't be read yet comes first as an empty stand-in, then again with the same id once it could.
		if (!message || messageStubType === WAMessageStubType.CIPHERTEXT) return false;
		const id = `${key.remoteJid}/${key.participant ?? ""}/${key.id}`;
		if (this.#seen.has(id)) return false;
		this.#seen.add(id);
		if (this.#seen.size > SEEN_MAX) this.#seen.delete(this.#seen.values().next().value!);
		return true;
	}

	/** The phone number behind a "LID", if WhatsApp told this device. */
	async phoneOf(lid: string): Promise<string | undefined> {
		const jid = await this.#socket?.signalRepository.lidMapping.getPNForLID(`${lid}@lid`);
		return accountOf(jid).phone;
	}

	/** The address of the account behind a phone number as people dial it; `null` when WhatsApp has none. */
	async addressOf(phone: string): Promise<string | null> {
		const socket = await this.#ready();
		const found = await socket.onWhatsApp(phone);
		if (!found) throw new Error("WhatsApp did not say whose number it is");
		return found.find(({ exists }) => exists)?.jid ?? null;
	}

	groupName(chat: string): string | undefined {
		return this.#groups.get(chat)?.subject;
	}

	/** Runs `work` after the earlier work for the same chat, so its messages are taken in order. */
	inOrder(chat: string, work: () => Promise<void>): Promise<void> {
		return queued(this.#work, chat, work);
	}

	/**
	 * The file of `message`. What its sender says of its size is not believed: past `max` bytes, or after some minutes,
	 * or once `signal` aborts, this rejects and nothing more is read.
	 */
	async download(message: WAMessage, max: number, signal: AbortSignal): Promise<Uint8Array> {
		const socket = this.#socket;
		if (!socket) throw new Error("WhatsApp is not connected");
		const over = new AbortController();
		const ends = AbortSignal.any([over.signal, signal, AbortSignal.timeout(DOWNLOAD_MAX_MS)]);
		const read = async () => {
			const stream = await downloadMediaMessage(
				message,
				"stream",
				{ host: socket.getMediaHost(), options: { signal: ends } },
				// Media WhatsApp's servers no longer have is uploaded again by the phone that sent it, if it is on.
				{ logger: SILENT, reuploadRequest: (old) => socket.updateMediaMessage(old) },
			);
			const chunks: Uint8Array[] = [];
			let size = 0;
			for await (const chunk of stream as AsyncIterable<Uint8Array>) {
				ends.throwIfAborted();
				size += chunk.byteLength;
				if (size > max) throw new Error(`larger than ${max / 2 ** 20} MiB`);
				chunks.push(chunk);
			}
			return Buffer.concat(chunks);
		};
		const ended = new Promise<never>((_, reject) => {
			const end = () => reject(new Error(signal.aborted ? "stopped" : "it took too long"));
			if (ends.aborted) end();
			else ends.addEventListener("abort", end, { once: true });
		});
		try {
			return await Promise.race([read(), ended]);
		} finally {
			ended.catch(() => {});
			over.abort();
		}
	}

	/** Shows the blue ticks: Pi took the message. */
	async markRead(message: WAMessage): Promise<void> {
		await this.#socket?.readMessages([message.key]);
	}

	typing(chat: string): void {
		this.stopTyping(chat, false);
		const until = Date.now() + TYPING_MAX_MS;
		const show = () => {
			if (Date.now() > until) return this.stopTyping(chat);
			if (this.#open) void this.#socket?.sendPresenceUpdate("composing", chat).catch(() => {});
		};
		this.#typing.set(chat, setInterval(show, TYPING_EVERY_MS));
		show();
	}

	stopTyping(chat: string, tell = true): void {
		const timer = this.#typing.get(chat);
		if (timer === undefined) return;
		clearInterval(timer);
		this.#typing.delete(chat);
		if (tell && this.#open) void this.#socket?.sendPresenceUpdate("paused", chat).catch(() => {});
	}

	/** Sends `text`, in parts when long; the first replies to `quoted`. */
	async post(chat: string, text: string, options: SendOptions = {}): Promise<void> {
		const parts = split(text, MESSAGE_MAX);
		await queued(this.#sends, chat, async () => {
			for (const [index, part] of parts.entries()) {
				if (index > 0) await new Promise((resolve) => setTimeout(resolve, PAUSE_BETWEEN_PARTS_MS));
				await this.#send(
					chat,
					{ text: part, linkPreview: null },
					index === 0 ? options : { ...options, quoted: undefined },
				);
			}
		});
	}

	async postFile(chat: string, content: AnyMessageContent, options: SendOptions = {}): Promise<void> {
		await queued(this.#sends, chat, () => this.#send(chat, content, options));
	}

	async #send(chat: string, content: AnyMessageContent, { quoted, expiration }: SendOptions): Promise<void> {
		// The same id each time: should WhatsApp have got the message before the connection broke, it shows it once.
		const messageId = generateMessageIDV2(this.#login.state.creds.me?.id);
		for (let tries = 1; ; tries++) {
			const socket = await this.#ready();
			try {
				await socket.sendMessage(chat, content, {
					messageId,
					...(quoted ? { quoted } : {}),
					...(expiration ? { ephemeralExpiration: expiration } : {}),
				});
				return;
			} catch (error) {
				if (tries === SEND_TRIES || !(isDisconnect(error) || !this.#open || this.#socket !== socket)) throw error;
				// The news that the connection closed may follow the failure.
				await new Promise((resolve) => setTimeout(resolve, PAUSE_BETWEEN_PARTS_MS));
			}
		}
	}

	/** The open connection, waiting for one that is being restored. */
	async #ready(): Promise<Socket> {
		if (!this.#open && !this.#stopped)
			await new Promise<void>((resolve) => {
				const wake = () => {
					clearTimeout(timer);
					this.#waiting.delete(wake);
					resolve();
				};
				const timer = setTimeout(wake, SEND_WAIT_MS);
				this.#waiting.add(wake);
			});
		if (!this.#open || !this.#socket) throw new Error("WhatsApp is not connected");
		return this.#socket;
	}
}

export interface SendOptions {
	readonly quoted?: WAMessage | undefined;
	/** The chat's disappearing-message timer in seconds. */
	readonly expiration?: number | undefined;
}

/** Baileys' errors carry the code their connection closed with. */
function isDisconnect(error: unknown): boolean {
	const code = (error as { readonly output?: { readonly statusCode?: number } } | null)?.output?.statusCode;
	return code === DisconnectReason.connectionClosed || code === DisconnectReason.connectionLost;
}

/** Runs `work` once the earlier work queued under `chat` is done. */
export function queued(queues: Map<string, Promise<unknown>>, chat: string, work: () => Promise<void>): Promise<void> {
	const next = (queues.get(chat) ?? Promise.resolve()).catch(() => {}).then(work);
	queues.set(chat, next);
	const done = () => {
		if (queues.get(chat) === next) queues.delete(chat);
	};
	next.then(done, done);
	return next;
}

/** Baileys logs phone numbers, addresses and message contents. None of it belongs in Pi's log. */
const SILENT = {
	level: "silent",
	child: () => SILENT,
	trace: () => {},
	debug: () => {},
	info: () => {},
	warn: () => {},
	error: () => {},
};
