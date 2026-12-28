// WhatsApp for the tests: `whatsapp/network.ts`, the one file that reaches its servers, replaced in a copy of the
// plugin. The rest is real: Baileys' login records and message formats, and all of the plugin.
import { cp, mkdtemp, readdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import type { AnyMessageContent, GroupMetadata, proto, WAMessage } from "baileys";
import type { connect } from "../whatsapp/network.ts";

type Config = Parameters<typeof connect>[0];
type Listener = (value: never) => unknown;

export const BOT = { phone: "15550001111", lid: "900000000000001" };
export const ANN = { phone: "447700900123", lid: "900000000000002", name: "Ann" };
export const BOB = { phone: "447700900456", lid: "900000000000003", name: "Bob" };
export const FRIENDS = "120363000000000001@g.us";
export const FAMILY = "120363000000000002@g.us";

export interface Sent {
	readonly to: string;
	readonly content: AnyMessageContent & { text?: string };
	readonly quoted?: string;
	readonly expiration?: number | string;
}

/** What the replaced module calls, found through `globalThis`: the server runs in the test's process. */
const SLOT = "pi-roam-whatsapp.test";
const STAND_IN = `
const fake = globalThis[Symbol.for(${JSON.stringify(SLOT)})];
export const connect = (config) => fake.connect(config);
export const downloadMediaMessage = (message) => fake.download(message);
export const fetchLatestWaWebVersion = () => fake.version();
`;

/** The plugin in a folder of its own, as an installed one is: Pi loads none from a folder that has Pi in it. */
export async function copyOfPlugin(): Promise<string> {
	const root = fileURLToPath(new URL("../", import.meta.url));
	const plugin = await mkdtemp(join(tmpdir(), "whatsapp-plugin-"));
	for (const name of await readdir(root))
		if (/\.(ts|tsx|json|md)$/.test(name) || name === "whatsapp")
			await cp(join(root, name), join(plugin, name), { recursive: true });
	// The packages are installed at the repository's top, once for all its plugins.
	await symlink(join(root, "../../node_modules"), join(plugin, "node_modules"));
	return plugin;
}

export async function startWhatsApp() {
	const sent: Sent[] = [];
	const sendIds: (string | undefined)[] = [];
	const read: string[] = [];
	const presence: { kind: string; to?: string }[] = [];
	const phones = new Map([BOT, ANN, BOB].map(({ phone, lid }) => [`${lid}@lid`, `${phone}@s.whatsapp.net`]));
	const groups = new Map<string, Partial<GroupMetadata>>([
		[FRIENDS, { id: FRIENDS, subject: "Friends" }],
		[FAMILY, { id: FAMILY, subject: "Family" }],
	]);
	/** A message's file; `"never"` for one that doesn't come, `"endless"` for one that doesn't end. */
	const media = new Map<string, Uint8Array | "never" | "endless">();
	const accounts = new Map<string, string>();
	const pulled = { bytes: 0 };
	const connections: Connection[] = [];
	const logouts: string[] = [];
	let ids = 0;
	let refuseWith: number | undefined;
	let groupsHeld: Promise<void> | undefined;
	let breaks = 0;
	let groupsFail = 0;
	let startsFail = 0;

	class Connection {
		readonly config: Config;
		readonly #listeners = new Map<string, Set<Listener>>();
		open = false;
		destroyed = false;
		readonly ev = {
			on: (event: string, listener: Listener) => {
				if (!this.#listeners.has(event)) this.#listeners.set(event, new Set());
				this.#listeners.get(event)!.add(listener);
			},
		};
		readonly signalRepository = { lidMapping: { getPNForLID: async (lid: string) => phones.get(lid) ?? null } };

		constructor(config: Config) {
			this.config = config;
		}
		get user() {
			return this.config.auth.creds.me;
		}
		emit(event: string, value: unknown) {
			for (const listener of this.#listeners.get(event) ?? []) listener(value as never);
		}
		async connect() {
			this.emit("connection.update", { connection: "connecting" });
			await sleep(5);
			if (refuseWith !== undefined) return this.drop(refuseWith);
			if (this.config.auth.creds.account) this.opened();
			else this.emit("connection.update", { qr: `qr-${++ids}` });
		}
		opened() {
			this.open = true;
			this.emit("connection.update", { connection: "open" });
		}
		/** A phone confirmed the link: the login becomes the number's, then WhatsApp has it connect again. */
		confirm() {
			Object.assign(this.config.auth.creds, {
				me: { id: `${BOT.phone}:7@s.whatsapp.net`, lid: `${BOT.lid}:7@lid` },
				account: { details: Buffer.from("stand-in") },
			});
			this.emit("creds.update", {});
			this.drop(515);
		}
		/** Ends the connection as WhatsApp or the network does, and follows the reconnect policy. */
		drop(statusCode: number) {
			this.open = false;
			this.emit("connection.update", { connection: "close" });
			const policy = this.config.reconnect as (context: object) => number | false;
			const delay = policy({
				error: undefined,
				statusCode,
				initiatedBy: "server",
				attempt: 1,
				isLoggedIn: this.config.auth.creds.me !== undefined,
			});
			// Baileys waits seconds between attempts; that it would is what counts here.
			if (delay !== false) setTimeout(() => !this.destroyed && void this.connect(), 5);
			return delay;
		}
		async destroy() {
			this.destroyed = true;
			this.open = false;
		}
		async logout() {
			logouts.push(this.user?.id ?? "");
		}
		async requestPairingCode(phone: string) {
			this.config.auth.creds.me = { id: `${phone}@s.whatsapp.net`, name: "~" };
			return "ABCD1234";
		}
		async groupFetchAllParticipating() {
			await groupsHeld;
			if (groupsFail > 0) {
				groupsFail--;
				throw new Error("timed out");
			}
			return Object.fromEntries(groups);
		}
		async groupMetadata(id: string) {
			return groups.get(id);
		}
		async onWhatsApp(phone: string) {
			const jid = accounts.has(phone) ? accounts.get(phone)! : `${phone}@s.whatsapp.net`;
			return jid === "" ? [] : [{ jid, exists: true }];
		}
		async readMessages(keys: { id?: string | null }[]) {
			read.push(...keys.map(({ id }) => id ?? ""));
		}
		async sendPresenceUpdate(kind: string, to?: string) {
			presence.push({ kind, ...(to ? { to } : {}) });
		}
		getMediaHost() {
			return "stand-in";
		}
		async sendMessage(
			to: string,
			content: Sent["content"],
			options: { quoted?: WAMessage; ephemeralExpiration?: number; messageId?: string },
		) {
			if (!this.open) throw new Error("not connected");
			sendIds.push(options.messageId);
			if (breaks > 0) {
				breaks--;
				this.drop(428);
				throw Object.assign(new Error("Connection Closed"), { output: { statusCode: 428 } });
			}
			sent.push({
				to,
				content,
				...(options.quoted?.key.id ? { quoted: options.quoted.key.id } : {}),
				...(options.ephemeralExpiration ? { expiration: options.ephemeralExpiration } : {}),
			});
		}
	}

	const slot = globalThis as unknown as Record<symbol, unknown>;
	slot[Symbol.for(SLOT)] = {
		connect: (config: Config) => {
			if (startsFail > 0) {
				startsFail--;
				throw new Error("not ready");
			}
			const connection = new Connection(config);
			connections.push(connection);
			return connection as unknown as ReturnType<typeof connect>;
		},
		download: async (message: WAMessage) => {
			const bytes = media.get(message.key.id ?? "");
			if (!bytes) throw new Error("gone from WhatsApp's servers");
			if (bytes === "never") return new Promise(() => {});
			if (bytes !== "endless") return Readable.from([bytes]);
			return Readable.from(
				(function* () {
					for (;;) {
						pulled.bytes += 2 ** 20;
						yield Buffer.alloc(2 ** 20);
					}
				})(),
			);
		},
		version: async () => ({ version: [2, 3000, 42], isLatest: true }),
	};

	const plugin = await copyOfPlugin();
	await writeFile(join(plugin, "whatsapp", "network.ts"), STAND_IN);

	const latest = () => {
		const connection = connections.at(-1);
		if (!connection) throw new Error("the plugin has not connected");
		return connection;
	};
	return {
		plugin,
		sent,
		sendIds,
		read,
		presence,
		groups,
		media,
		pulled,
		/** The address of a dialled number's account where it differs; `""` for a number without one. */
		accounts,
		connections,
		logouts,
		latest,
		/** Every connection from now on is refused with `code`; `undefined` lets them through again. */
		refuse(code: number | undefined) {
			refuseWith = code;
		},
		/** Lists of groups wait from now on, until the answer is called. */
		holdGroups(): () => void {
			let release = () => {};
			groupsHeld = new Promise((resolve) => {
				release = () => {
					groupsHeld = undefined;
					resolve();
				};
			});
			return () => release();
		},
		failStarts(times: number) {
			startsFail = times;
		},
		failGroups(times: number) {
			groupsFail = times;
		},
		/** The connection breaks during each of the next `times` sends. */
		breakSends(times: number) {
			breaks = times;
		},
		/** Has `from` write in `chat` (the private chat by default) and answers the message's id. */
		say(
			from: typeof ANN,
			message: string | proto.IMessage,
			{
				chat,
				late = false,
				hidden = false,
				age = 0,
				unreadable = false,
			}: { chat?: string; late?: boolean; hidden?: boolean; age?: number; unreadable?: boolean } = {},
		) {
			const id = `M${++ids}`;
			const [address, alternative] = [`${from.lid}@lid`, `${from.phone}@s.whatsapp.net`];
			const envelope = {
				key: chat
					? {
							remoteJid: chat,
							participant: address,
							...(hidden ? {} : { participantAlt: alternative }),
							id,
							fromMe: false,
						}
					: { remoteJid: address, ...(hidden ? {} : { remoteJidAlt: alternative }), id, fromMe: false },
				pushName: from.name,
				messageTimestamp: Math.floor(Date.now() / 1000) - age,
				message: typeof message === "string" ? { conversation: message } : message,
			};
			const deliver = (one: object) =>
				latest().emit("messages.upsert", { type: late ? "append" : "notify", messages: [one] });
			if (unreadable) deliver({ ...envelope, message: undefined, messageStubType: 2 });
			deliver(envelope);
			return id;
		},
		/** The `count`th message sent since the start, once it is there. */
		async waitFor(count: number): Promise<Sent> {
			const deadline = Date.now() + 20_000;
			while (sent.length < count) {
				if (Date.now() > deadline)
					throw new Error(`waiting for message ${count}, sent so far: ${JSON.stringify(sent)}`);
				await sleep(20);
			}
			return sent[count - 1];
		},
		async close() {
			delete slot[Symbol.for(SLOT)];
			await rm(plugin, { recursive: true, force: true });
		},
	};
}

/** `text` with a mention of the bot, as WhatsApp writes one. */
export function mention(text: string): proto.IMessage {
	return {
		extendedTextMessage: { text: `@${BOT.lid} ${text}`, contextInfo: { mentionedJid: [`${BOT.lid}@lid`] } },
	};
}
