// The bridge on the server, one per Pi: the linked numbers' rows and logins, a live connection for each one switched
// on, and the way of each message.
//
// - The owner's private chat and every group switched on have a session of their own. It is made at the chat's first
//   message, for the person who added the number, and made anew once archived, removed or left behind by `/new`.
// - A message reaches an agent only if its sender may use it: in the private chat the owner, in a group the owner or
//   everyone, as set there. A sender WhatsApp doesn't identify as the owner's phone number is not the owner.
// - A session's answers come back through its own worker (`WhatsAppRelay`) and are posted to the chat it belongs to.
import { randomBytes } from "node:crypto";
import {
	and,
	bool,
	type Ctx,
	eq,
	type FacetHost,
	inArray,
	invalid,
	opt,
	PersonId,
	type PiRoamPrincipal,
	query,
	reportError,
	SessionId,
	sessionOf,
	str,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { makeWorkspace, ServerRuntime, Things } from "@earendil-works/pi-roam/v1/server";
import { MachineConnections, reachMachine } from "@earendil-works/pi-roam/v1/server/environments";
import { Secrets, withSecret } from "@earendil-works/pi-roam/v1/server/secrets";
import { SessionControl, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import type { WAMessage } from "baileys";
import { type Audience, NumberId, type NumberStatus, type Pairing } from "./contract.ts";
import { WhatsAppBridge } from "./own.server.ts";
import { type Command, FILE_BYTES_MAX, NOTHING_RUNS, type RunEnded, WhatsAppWorker } from "./own.ts";
import { whatsappPlugin } from "./plugin.ts";
import { extensionOf, outgoing, safeName, VOICE_EXTENSIONS } from "./whatsapp/files.ts";
import { toWhatsApp } from "./whatsapp/format.ts";
import { type Account, accountOf, type Incoming, inbound } from "./whatsapp/inbound.ts";
import { Link, type LinkOptions, queued, type SendOptions } from "./whatsapp/link.ts";
import { KEY_BYTES, openLogin, type Records, Sealer } from "./whatsapp/login.ts";
import { transcribe } from "./whatsapp/speech.ts";

/** `key` and `speechKey` are Secrets' tokens, never the values; empty for none. */
const Numbers = whatsappPlugin.table("numbers", {
	version: 1,
	columns: {
		number: NumberId,
		workspace: WorkspaceId,
		maker: PersonId,
		owner: str(),
		/** The address of the owner's account as WhatsApp has it; empty until it said, `NO_ACCOUNT` when it has none. */
		ownerAddress: str(),
		enabled: bool(),
		linked: bool(),
		key: str(),
		speechUrl: str(),
		speechModel: str(),
		speechKey: str(),
	},
	key: ["number"],
});

/** One row per group ever switched on, and one for the owner's private chat (`DIRECT`). */
const Chats = whatsappPlugin.table("chats", {
	version: 1,
	columns: {
		number: NumberId,
		chat: str(),
		name: str(),
		on: bool(),
		audience: str<Audience>(),
		session: opt(SessionId),
	},
	key: ["number", "chat"],
});

/** A number's login, each record sealed (`whatsapp/login.ts`). */
const LoginRecords = whatsappPlugin.table("login-records", {
	version: 1,
	columns: { number: NumberId, record: str(), sealed: str() },
	key: ["number", "record"],
});

const DIRECT = "direct";
const NO_ACCOUNT = "none";
/** How long an answer, or a file an agent sends, waits for a number that is being connected. */
const ANSWER_WAIT_MS = 5 * 60_000;
const FILE_WAIT_MS = 30_000;
const NUMBERS_MAX = 500;
const CHATS_MAX = 10_000;
/** How many records one read asks the store for. */
const RECORDS_AT_ONCE = 200;
/** What was written while Pi was off is still answered when it is this recent. */
const LATE_MAX_SECONDS = 24 * 60 * 60;

/** Right after Pi starts, the vault that holds a login's key may not be there yet. */
const OPEN_RETRY_MS = [500, 2_000, 10_000, 30_000];

const HELP = [
	"*/new* starts a new conversation. The one so far stays in Pi.",
	"*/stop* stops what Pi is doing.",
	"*/status* says whether Pi is working.",
	"*/compact* shortens a long conversation's memory.",
].join("\n");

type Context = Ctx<PiRoamPrincipal>;

interface Live {
	readonly status: NumberStatus;
	readonly pairing: Pairing;
	/** The groups the number is in, by address, with their names; undefined until WhatsApp said. */
	readonly groups?: ReadonlyMap<string, string>;
}

/** Where a chat's next answer goes, as its last message left it. */
interface Reply extends SendOptions {
	readonly to: string;
}

export function serveBridge(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(WhatsAppBridge, (_params, self) => {
		const numbers = self.table(Numbers);
		const chats = self.table(Chats);
		const records = self.table(LoginRecords);
		const numberRows = self.query(numbers, query(Numbers), NUMBERS_MAX);
		const chatRows = self.query(chats, query(Chats), CHATS_MAX);
		const secrets = self.get(Secrets, {});
		const runtime = self.registry(ServerRuntime);
		const machines = self.registry(MachineConnections);
		const live = self.writable<Readonly<Record<string, Live>>>({});
		const replies = new Map<string, Reply>();
		const links = self.open(
			async () => new Map<NumberId, Link>(),
			async (running) => {
				const open = [...running.values()];
				running.clear();
				await Promise.all(open.map((link) => link.stop()));
			},
		);
		/** The messages being taken, by chat: `/stop` ends them too. */
		const taking = new Map<string, Set<AbortController>>();
		const answers = new Map<string, Promise<unknown>>();
		const turns = new Map<NumberId, Promise<unknown>>();
		const resuming = new Set<NumberId>();

		// A connection lives as long as the server, not as the call that started it.
		const serverContext = new Promise<Context>((resolve) =>
			self.onLive(async (ctx) => {
				resolve(ctx);
				await new Promise<void>((done) => {
					if (ctx.abortSignal?.aborted) return done();
					ctx.abortSignal?.addEventListener("abort", () => done(), { once: true });
				});
			}),
		);

		const asServer = <T>(work: (root: Context) => Promise<T>, ctx: Context) => runtime.value.host.root(work, ctx);

		/** One change at a time to a number's connection and login. */
		const oneAtATime = <T>(number: NumberId, work: () => Promise<T>): Promise<T> => {
			const next = (turns.get(number) ?? Promise.resolve()).catch(() => {}).then(work);
			turns.set(number, next);
			const done = () => {
				if (turns.get(number) === next) turns.delete(number);
			};
			next.then(done, done);
			return next;
		};

		const say = (number: NumberId, change: Partial<Live>) => {
			const before = live.value[number] ?? { status: { kind: "unlinked" }, pairing: null };
			live.set({ ...live.value, [number]: { ...before, ...change } });
		};
		const forget = (number: NumberId) => {
			const { [number]: _, ...others } = live.value;
			live.set(others);
		};

		const rowOf = async (number: NumberId, ctx: Context) => {
			const row = await self.tx((tx) => tx.get(numbers, { number }), ctx);
			if (!row) throw invalid("args", "whatsapp: this number was removed");
			return row;
		};

		const recordsOf = (number: NumberId, ctx: Context): Records => ({
			read: (names) =>
				self.tx(async (tx) => {
					const found = new Map<string, string>();
					for (let at = 0; at < names.length; at += RECORDS_AT_ONCE) {
						const some = names.slice(at, at + RECORDS_AT_ONCE);
						const page = await tx.page(
							records,
							query(LoginRecords).where((row) => and(eq(row.number, number), inArray(row.record, some))),
							RECORDS_AT_ONCE,
						);
						for (const row of page.items) found.set(row.record, row.sealed);
					}
					return found;
				}, ctx),
			write: (changes) =>
				self.tx(async (tx) => {
					// A late save of a login that was removed meanwhile must not bring it back.
					if (!(await tx.get(numbers, { number }))?.key) return;
					for (const [record, sealed] of changes) {
						if (sealed === null) tx.delete(records, { number, record });
						else tx.put(records, { number, record, sealed });
					}
				}, ctx),
		});

		const stopLink = async (number: NumberId) => {
			const link = links.value.get(number);
			links.value.delete(number);
			await link?.stop();
		};

		/** Forgets the login: the number is not linked any more. */
		const dropLogin = async (number: NumberId, ctx: Context) => {
			const key = await self.tx(async (tx) => {
				const row = await tx.get(numbers, { number });
				if (row) tx.update(numbers, { number }, { linked: false, key: "" });
				tx.deleteWhere(records, (record) => eq(record.number, number));
				return row?.key;
			}, ctx);
			if (key) await secrets.remove({ thing: number, token: key }, ctx);
		};

		const openLink = async (number: NumberId, key: string, options: LinkOptions, ctx: Context) => {
			const background = await serverContext;
			const sealer = await withSecret(secrets, { thing: number, token: key }, (value) => new Sealer(value), ctx);
			const login = await openLogin(recordsOf(number, background), sealer);
			const current = () => links.value.get(number) === link;
			const link: Link = new Link(
				login,
				{
					status: (status) => current() && say(number, { status }),
					pairing: (pairing) => current() && say(number, { pairing }),
					linked: async () => {
						await self.tx(async (tx) => {
							const row = await tx.get(numbers, { number });
							if (row && !row.linked) tx.update(numbers, { number }, { linked: true });
						}, background);
						void findOwner(number, background);
					},
					ended: async (reason) => {
						if (!current()) return;
						say(number, { status: { kind: "failed", reason }, pairing: null });
						// A login WhatsApp ended, or one no phone ever confirmed, is of no further use.
						if (reason === "logged-out" || options.pair) {
							await oneAtATime(number, async () => {
								const linked = (await self.tx((tx) => tx.get(numbers, { number }), background))?.linked;
								if (current() && (reason === "logged-out" || !linked)) await dropLogin(number, background);
							});
						}
					},
					message: (message) => {
						if (current()) void receive(number, link, message, background);
					},
					left: (group) => self.tx(async (tx) => tx.delete(chats, { number, chat: group }), background),
					groups: async (groups, complete) => {
						if (!current()) return;
						say(number, { groups });
						await followGroups(number, groups, complete, background);
					},
					report: (what, error) => reportError(`whatsapp: ${what}`, error, background),
				},
				options,
			);
			links.value.set(number, link);
			try {
				link.start();
			} catch (error) {
				await stopLink(number);
				throw error;
			}
		};

		/** Connects a linked number that isn't, trying a few times. */
		const resume = async (number: NumberId): Promise<void> => {
			if (resuming.has(number)) return;
			resuming.add(number);
			const background = await serverContext;
			try {
				for (let tries = 0; !background.abortSignal?.aborted; tries++) {
					const wait = await oneAtATime(number, async () => {
						const row = await self.tx((tx) => tx.get(numbers, { number }), background);
						if (!row?.enabled || !row.linked || links.value.has(number)) return undefined;
						try {
							await openLink(number, row.key, {}, background);
							return undefined;
						} catch (error) {
							reportError("whatsapp: opening the login", error, background);
							const next = OPEN_RETRY_MS[tries];
							if (next === undefined)
								say(number, { status: { kind: "failed", reason: "secret" }, pairing: null });
							return next;
						}
					});
					if (wait === undefined) return;
					await new Promise<void>((resolve) => void setTimeout(resolve, wait).unref());
				}
			} catch (error) {
				if (!background.abortSignal?.aborted) reportError("whatsapp: connecting a number", error, background);
			} finally {
				resuming.delete(number);
			}
		};

		/** Renamed groups are renamed here. A group the number left is switched off: whoever adds it again starts over. */
		const followGroups = (number: NumberId, groups: ReadonlyMap<string, string>, complete: boolean, ctx: Context) =>
			self.tx(async (tx) => {
				const known = await tx.page(
					chats,
					query(Chats).where((row) => eq(row.number, number)),
					CHATS_MAX,
				);
				for (const { chat, name } of known.items) {
					if (chat === DIRECT) continue;
					const now = groups.get(chat);
					if (now === undefined && complete) tx.delete(chats, { number, chat });
					else if (now !== undefined && now !== name) tx.update(chats, { number, chat }, { name: now });
				}
			}, ctx);

		self.onLive(async (ctx) => {
			// What a save or a link attempt cut short by a stop of the server left behind.
			const rows = await self.tx((tx) => tx.page(numbers, query(Numbers), NUMBERS_MAX), ctx);
			for (const { number } of rows.items) {
				await oneAtATime(number, async () => {
					const read = () => self.tx((tx) => tx.get(numbers, { number }), ctx);
					const before = await read();
					if (before?.key && !before.linked && !links.value.has(number)) await dropLogin(number, ctx);
					const row = await read();
					if (!row) return;
					await secrets.keepOnly(
						{ thing: number, tokens: [row.key, row.speechKey].filter((token) => token !== "") },
						ctx,
					);
				}).catch((error) => reportError("whatsapp: clearing leftovers", error, ctx));
			}
		});

		self.on(numberRows, async ({ value: rows }) => {
			const wanted = new Map(rows.map((row) => [row.number, row]));
			for (const number of [...links.value.keys()]) {
				const row = wanted.get(number);
				if (row?.enabled) continue;
				await oneAtATime(number, async () => {
					await stopLink(number);
					forget(number);
				});
			}
			for (const { number, enabled, linked } of rows)
				if (enabled && linked && !links.value.has(number)) void resume(number);
		});

		/** Asks WhatsApp for the owner's account: in some countries its address isn't the number as people dial it. */
		const findOwner = async (number: NumberId, ctx: Context): Promise<void> => {
			try {
				const link = links.value.get(number);
				const { owner, ownerAddress } = await rowOf(number, ctx);
				if (!link?.connected || owner === "" || (ownerAddress !== "" && ownerAddress !== NO_ACCOUNT)) return;
				const address = (await link.addressOf(owner)) ?? NO_ACCOUNT;
				await self.tx(async (tx) => {
					if ((await tx.get(numbers, { number }))?.owner === owner)
						tx.update(numbers, { number }, { ownerAddress: address });
				}, ctx);
			} catch (error) {
				reportError("whatsapp: looking up the owner's number", error, ctx);
			}
		};

		const isOwner = async (
			{ owner, ownerAddress }: { readonly owner: string; readonly ownerAddress: string },
			sender: Account,
			link: Link,
		): Promise<boolean> => {
			if (owner === "") return false;
			const account = accountOf(ownerAddress);
			if (account.lid !== undefined && account.lid === sender.lid) return true;
			const phone = sender.phone ?? (sender.lid === undefined ? undefined : await link.phoneOf(sender.lid));
			return phone !== undefined && (phone === owner || phone === account.phone);
		};

		const receive = async (number: NumberId, link: Link, message: WAMessage, ctx: Context): Promise<void> => {
			const input = inbound(message, link.me);
			if (!input?.addressed || Date.now() / 1000 - input.sentAt > LATE_MAX_SECONDS) return;
			const chat = input.group ? input.chat : DIRECT;
			const key = replyKey(number, chat);
			const ends = new AbortController();
			const handle = async () => {
				const row = await rowOf(number, ctx);
				const known = await self.tx((tx) => tx.get(chats, { number, chat }), ctx);
				if (input.group && !known?.on) return;
				const byOwner = await isOwner(row, input.sender, link);
				if (!byOwner && !(input.group && known?.audience === "everyone")) return;
				if (links.value.get(number) !== link || ends.signal.aborted) return;
				await take(number, link, chat, input, message, byOwner, ends.signal, ctx);
			};
			try {
				// A stop must not wait behind the very work it is to end.
				if (input.command === "stop") return await handle();
				const all = taking.get(key) ?? new Set();
				taking.set(key, all.add(ends));
				try {
					await link.inOrder(chat, handle);
				} finally {
					all.delete(ends);
					if (all.size === 0) taking.delete(key);
				}
			} catch (error) {
				reportError("whatsapp: receiving a message", error, ctx);
			}
		};

		/** Takes a message of someone who may use the chat's agent. */
		const take = async (
			number: NumberId,
			link: Link,
			chat: string,
			input: Incoming,
			message: WAMessage,
			byOwner: boolean,
			signal: AbortSignal,
			ctx: Context,
		): Promise<void> => {
			const reply: Reply = {
				to: input.chat,
				expiration: input.expiration,
				// In a private chat it is plain what an answer answers.
				...(input.group ? { quoted: message } : {}),
			};
			void link.markRead(message).catch((error) => reportError("whatsapp: marking as read", error, ctx));
			if (input.command) {
				const text = await command(number, link, chat, input.command, ctx).catch((error) => {
					reportError("whatsapp: a chat command", error, ctx);
					return "⚠️ Pi could not do that. Its log says why.";
				});
				await link.post(reply.to, text, reply);
				return;
			}
			replies.set(replyKey(number, chat), reply);
			link.typing(reply.to);
			try {
				const session = await sessionFor(number, chat, link.groupName(input.chat) ?? "WhatsApp", ctx);
				const parts = [quoteText(input), input.text];
				if (input.attachment) parts.push(await attachmentText(number, link, session, input, message, signal, ctx));
				const text = parts.filter((part) => part !== "").join("\n");
				if (text === "" || signal.aborted) return link.stopTyping(reply.to);
				// Switched off, or removed, while a large file came in.
				const still = await self.tx((tx) => tx.get(chats, { number, chat }), ctx);
				if (!still?.on || still.session !== session || links.value.get(number) !== link)
					return link.stopTyping(reply.to);
				await asServer(
					async (root) =>
						(await root.get(SessionControl, { session })).send(
							{
								text,
								author: {
									kind: "plugin",
									plugin: whatsappPlugin.name,
									name: authorName(input, byOwner),
								},
								requestId: `whatsapp:${input.chat}:${input.id}`.slice(0, 200),
								whenBusy: "steer",
							},
							root,
						),
					ctx,
				);
			} catch (error) {
				link.stopTyping(reply.to);
				reportError("whatsapp: handing a message to Pi", error, ctx);
				await link.post(reply.to, "⚠️ Pi could not take this message. Its log says why.", reply);
			}
		};

		const command = async (
			number: NumberId,
			link: Link,
			chat: string,
			name: Command,
			ctx: Context,
		): Promise<string> => {
			if (name === "help") return HELP;
			const cut = name === "stop" ? [...(taking.get(replyKey(number, chat)) ?? [])] : [];
			for (const one of cut) one.abort();
			const session = (await self.tx((tx) => tx.get(chats, { number, chat }), ctx))?.session;
			const run = (worker: "stop" | "status" | "compact", of: SessionId) =>
				asServer(
					async (root) => (await root.get(WhatsAppWorker, { session: of })).command({ command: worker }, root),
					ctx,
				);
			if (name === "new") {
				if (session) {
					// The old conversation must not go on working unseen. It may be archived, with nothing to stop.
					await run("stop", session).catch(() => {});
					await self.tx(async (tx) => tx.update(chats, { number, chat }, { session: undefined }), ctx);
				}
				const to = replies.get(replyKey(number, chat))?.to;
				if (to) link.stopTyping(to);
				return "New conversation. The last one stays in Pi.";
			}
			if (!session)
				return name === "stop"
					? cut.length > 0
						? "Stopped."
						: NOTHING_RUNS
					: "There is no conversation yet. Send a message to start one.";
			const { text } = await run(name, session);
			if (name === "stop") {
				const to = replies.get(replyKey(number, chat))?.to;
				if (to) link.stopTyping(to);
				if (cut.length > 0 && text === NOTHING_RUNS) return "Stopped.";
			}
			return text;
		};

		/** The chat's session, made when it has none or its last one was archived or removed. */
		const sessionFor = (number: NumberId, chat: string, name: string, ctx: Context): Promise<SessionId> =>
			asServer(async (root) => {
				const things = await root.get(Things, {});
				const known = await self.tx((tx) => tx.get(chats, { number, chat }), root);
				if (known?.session) {
					const [state] = await things.archivedOf({ workspaces: [known.session] }, root);
					if (state && !state.archived) return known.session;
				}
				const { workspace: place, maker } = await rowOf(number, root);
				const { workspace } = await makeWorkspace(
					things,
					SessionWorkspace,
					{ workspace: place, name, input: { shared: false }, by: { kind: "person", person: maker } },
					root,
				);
				const session = sessionOf(workspace);
				await self.tx(async (tx) => {
					if (await tx.get(chats, { number, chat })) tx.update(chats, { number, chat }, { session });
					else if (chat === DIRECT) tx.put(chats, { number, chat, name, on: true, audience: "owner", session });
				}, root);
				return session;
			}, ctx);

		/** What an agent reads of an attachment: where it is on its machine, and a voice note's words. */
		const attachmentText = async (
			number: NumberId,
			link: Link,
			session: SessionId,
			{ attachment }: Incoming,
			message: WAMessage,
			signal: AbortSignal,
			ctx: Context,
		): Promise<string> => {
			if (!attachment) return "";
			const what = attachment.voice ? "voice note" : "attachment";
			const name = safeName(attachment.name);
			let data: Uint8Array;
			try {
				if (attachment.bytes > FILE_BYTES_MAX) throw new Error("larger than 50 MiB");
				data = await link.download(message, FILE_BYTES_MAX, signal);
			} catch (error) {
				if (signal.aborted) return "";
				reportError("whatsapp: downloading an attachment", error, ctx);
				return `[${what}: ${name}, not downloaded: ${error instanceof Error ? error.message : "unavailable"}]`;
			}
			const [saved, words] = await Promise.all([
				saveFile(session, name, data, ctx).then(
					(path) =>
						`saved at ${path}${/\.(png|jpe?g|gif|webp)$/i.test(name) ? "; an image: read it to see it" : ""}`,
					(error) => {
						reportError("whatsapp: saving an attachment", error, ctx);
						return `not saved: ${error instanceof Error ? error.message : "the machine is unavailable"}`;
					},
				),
				attachment.voice ? wordsOf(number, name, data, ctx) : undefined,
			]);
			return `[${what}: ${name}, ${saved}]${words ? `\nTranscribed: ${words}` : ""}`;
		};

		const wordsOf = async (
			number: NumberId,
			name: string,
			audio: Uint8Array,
			ctx: Context,
		): Promise<string | undefined> => {
			const { speechUrl: url, speechModel: model, speechKey } = await rowOf(number, ctx);
			if (url === "") return undefined;
			try {
				const key = speechKey ? await withSecret(secrets, { thing: number, token: speechKey }, decode, ctx) : "";
				return await transcribe({ url, model, key }, name, audio, ctx.abortSignal);
			} catch (error) {
				reportError("whatsapp: transcribing a voice note", error, ctx);
				return undefined;
			}
		};

		const saveFile = async (session: SessionId, name: string, data: Uint8Array, ctx: Context): Promise<string> => {
			const machine = await asServer(async (root) => {
				const location = await (await root.get(WhatsAppWorker, { session })).location({}, root);
				if (!location) throw new Error("the session works on no machine");
				return reachMachine(await root.get(Things, {}), machines.value, session, location.machine, root);
			}, ctx);
			if (!machine) throw new Error("the session's machine is unavailable");
			const { env, uploads } = machine;
			const folder = await env.joinPath([uploads, session], ctx);
			if (!folder.ok) throw folder.error;
			const made = await env.createDir(folder.value, { recursive: true }, ctx);
			if (!made.ok) throw made.error;
			const path = await env.joinPath([folder.value, `${randomBytes(4).toString("hex")}-${name}`], ctx);
			if (!path.ok) throw path.error;
			const written = await env.writeFile(path.value, data, ctx);
			if (!written.ok) throw written.error;
			return path.value;
		};

		/** The chat `session` answers in, if it still is one's, is switched on, and its number is linked. */
		const destination = async (session: SessionId, ctx: Context) => {
			const { items } = await self.tx(
				(tx) =>
					tx.page(
						chats,
						query(Chats).where((row) => eq(row.session, session)),
						1,
					),
				ctx,
			);
			const row = items[0];
			if (!row?.on) return undefined;
			const { enabled, linked, owner, ownerAddress } = await rowOf(row.number, ctx);
			if (!enabled || !linked) return undefined;
			const key = replyKey(row.number, row.chat);
			const reply = replies.get(key);
			// Nobody wrote since the server started: a scheduled answer goes to the owner's account itself.
			const ownerChat =
				accountOf(ownerAddress).phone || accountOf(ownerAddress).lid ? ownerAddress : `${owner}@s.whatsapp.net`;
			const to = reply?.to ?? (row.chat === DIRECT ? ownerChat : row.chat);
			return { number: row.number, chat: row.chat, key, reply: { ...reply, to } };
		};

		/** The number's connection, waiting up to `wait` ms for one that is on its way, as after a start of the server. */
		const linkOf = async (number: NumberId, wait: number, ctx: Context): Promise<Link> => {
			for (const until = Date.now() + wait; ; ) {
				const link = links.value.get(number);
				if (link && !link.stopped) return link;
				const row = await rowOf(number, ctx);
				if (!row.enabled || !row.linked || Date.now() > until || ctx.abortSignal?.aborted)
					throw new Error("WhatsApp is not connected");
				await new Promise<void>((resolve) => void setTimeout(resolve, 500).unref());
			}
		};

		const changeChat = (
			{ number, chat }: { readonly number: NumberId; readonly chat: string },
			change: { readonly on?: boolean; readonly audience?: Audience },
			ctx: Context,
		) =>
			self.tx(async (tx) => {
				if (chat === DIRECT) throw invalid("args", "whatsapp: not a group");
				if (await tx.get(chats, { number, chat })) {
					tx.update(chats, { number, chat }, change);
					return;
				}
				const name = live.value[number]?.groups?.get(chat);
				if (name === undefined) throw invalid("args", "whatsapp: the number is not in this group");
				tx.put(chats, { number, chat, name, on: false, audience: "owner", ...change });
			}, ctx);

		return {
			numbers: self.derive([numberRows, chatRows, live], ([rows, chatList, now]) =>
				Object.fromEntries(
					rows.map((row) => {
						const own = chatList.filter((chat) => chat.number === row.number);
						const saved = new Map(own.filter(({ chat }) => chat !== DIRECT).map((chat) => [chat.chat, chat]));
						const state = now[row.number];
						const names = new Map([
							...[...saved.values()].map(({ chat, name }) => [chat, name] as const),
							...(state?.groups ?? []),
						]);
						const status: NumberStatus = !row.enabled
							? { kind: "off" }
							: (state?.status ?? { kind: row.linked ? "connecting" : "unlinked" });
						return [
							row.number,
							{
								status,
								pairing: status.kind === "linking" ? (state?.pairing ?? null) : null,
								enabled: row.enabled,
								owner: row.owner,
								ownerFound: row.ownerAddress !== NO_ACCOUNT,
								direct: own.find(({ chat }) => chat === DIRECT)?.session ?? null,
								groups: [...names]
									.map(([chat, name]) => ({
										chat,
										name,
										on: saved.get(chat)?.on ?? false,
										audience: saved.get(chat)?.audience ?? ("owner" as const),
										session: saved.get(chat)?.session ?? null,
									}))
									.sort((a, b) => a.name.localeCompare(b.name) || (a.chat < b.chat ? -1 : 1)),
								speech:
									row.speechUrl === ""
										? null
										: { url: row.speechUrl, model: row.speechModel, key: row.speechKey !== "" },
							},
						];
					}),
				),
			),
			sessions: self.derive([chatRows], ([rows]) =>
				Object.fromEntries(
					rows.flatMap(({ session, on, chat, name, audience }) =>
						on && session ? [[session, { chat, name, audience: chat === DIRECT ? null : audience }]] : [],
					),
				),
			),

			made: ({ number, workspace, maker }, ctx) =>
				self.tx(async (tx) => {
					tx.put(numbers, {
						number,
						workspace,
						maker,
						owner: "",
						ownerAddress: "",
						enabled: true,
						linked: false,
						key: "",
						speechUrl: "",
						speechModel: "",
						speechKey: "",
					});
					return null;
				}, ctx),

			setOwner: async ({ number, owner }, ctx) => {
				await self.tx(async (tx) => {
					const row = await tx.get(numbers, { number });
					if (!row) throw invalid("args", "whatsapp: this number was removed");
					if (row.owner === owner) return;
					tx.update(numbers, { number }, { owner, ownerAddress: "" });
					// Another person starts a conversation of their own.
					tx.delete(chats, { number, chat: DIRECT });
					replies.delete(replyKey(number, DIRECT));
				}, ctx);
				void findOwner(number, await serverContext);
				return null;
			},

			link: ({ number, phone }, ctx) =>
				oneAtATime(number, async () => {
					const row = await rowOf(number, ctx);
					if (row.linked) throw invalid("args", "whatsapp: this number is linked already; unlink it first");
					if (!row.enabled) throw invalid("args", "whatsapp: switch the number on first");
					await stopLink(number);
					await dropLogin(number, ctx);
					const value = randomBytes(KEY_BYTES);
					let key: string;
					try {
						key = await secrets.put({ thing: number, value }, ctx);
					} finally {
						value.fill(0);
					}
					await self.tx(async (tx) => tx.update(numbers, { number }, { key }), ctx);
					say(number, { status: { kind: "linking" }, pairing: null, groups: undefined });
					try {
						await openLink(number, key, { pair: { phone } }, ctx);
					} catch (error) {
						await dropLogin(number, ctx);
						forget(number);
						throw error;
					}
					return null;
				}),

			cancelLink: ({ number }, ctx) =>
				oneAtATime(number, async () => {
					if ((await rowOf(number, ctx)).linked) return null;
					await stopLink(number);
					await dropLogin(number, ctx);
					forget(number);
					return null;
				}),

			unlink: ({ number }, ctx) =>
				oneAtATime(number, async () => {
					const link = links.value.get(number);
					links.value.delete(number);
					await link?.unlink();
					await dropLogin(number, ctx);
					forget(number);
					return null;
				}),

			setEnabled: ({ number, enabled }, ctx) =>
				oneAtATime(number, async () => {
					const row = await rowOf(number, ctx);
					await self.tx(async (tx) => tx.update(numbers, { number }, { enabled }), ctx);
					// Switching on what stopped by itself is trying it again.
					if (enabled && row.enabled && row.linked && links.value.get(number)?.connected !== true) {
						await stopLink(number);
						say(number, { status: { kind: "connecting" }, pairing: null });
						void resume(number);
					}
					return null;
				}),

			switchGroup: async ({ number, chat, on }, ctx) => {
				await changeChat({ number, chat }, { on }, ctx);
				if (!on) links.value.get(number)?.stopTyping(chat);
				return null;
			},

			setAudience: async ({ number, chat, audience }, ctx) => {
				await changeChat({ number, chat }, { audience }, ctx);
				return null;
			},

			setSpeech: ({ number, url, model, key }, ctx) =>
				oneAtATime(number, async () => {
					const row = await rowOf(number, ctx);
					// A key typed for one server is never sent to another.
					const keeps = key === "" && row.speechKey !== "" && sameServer(row.speechUrl, url);
					const speechKey = keeps
						? row.speechKey
						: key === ""
							? ""
							: await secrets.put({ thing: number, value: new TextEncoder().encode(key) }, ctx);
					await self.tx(
						async (tx) => tx.update(numbers, { number }, { speechUrl: url, speechModel: model, speechKey }),
						ctx,
					);
					if (row.speechKey && row.speechKey !== speechKey)
						await secrets.remove({ thing: number, token: row.speechKey }, ctx);
					return null;
				}),

			removeSpeech: ({ number }, ctx) =>
				oneAtATime(number, async () => {
					const { speechKey } = await rowOf(number, ctx);
					await self.tx(
						async (tx) => tx.update(numbers, { number }, { speechUrl: "", speechModel: "", speechKey: "" }),
						ctx,
					);
					if (speechKey) await secrets.remove({ thing: number, token: speechKey }, ctx);
					return null;
				}),

			clear: ({ number }, ctx) =>
				oneAtATime(number, async () => {
					const link = links.value.get(number);
					links.value.delete(number);
					await link?.unlink();
					await self.tx(async (tx) => {
						tx.delete(numbers, { number });
						tx.deleteWhere(chats, (row) => eq(row.number, number));
						tx.deleteWhere(records, (row) => eq(row.number, number));
					}, ctx);
					forget(number);
					return null;
				}),

			ended: async ({ session, end }, ctx) => {
				const target = await destination(session, ctx);
				if (!target) return null;
				const { number, chat, key, reply } = target;
				links.value.get(number)?.stopTyping(reply.to);
				// The next answer without a new message, such as a scheduled one, replies to nothing.
				const before = replies.get(key);
				if (before) replies.set(key, { to: before.to, expiration: before.expiration });
				const text = answerText(end, chat === DIRECT);
				if (text === "") return null;
				const background = await serverContext;
				// The run is over: its worker does not wait for WhatsApp.
				void queued(answers, key, async () => {
					const link = await linkOf(number, ANSWER_WAIT_MS, background);
					await link.post(reply.to, text, reply);
				}).catch((error) => reportError("whatsapp: posting an answer", error, background));
				return null;
			},

			sendFile: async ({ session, name, data, caption, voice }, ctx) => {
				const target = await destination(session, ctx);
				if (!target) throw invalid("args", "whatsapp: this session has no chat that is switched on");
				if (voice && !VOICE_EXTENSIONS.has(extensionOf(name)))
					throw invalid("args", "whatsapp: a voice note is an .ogg file with Opus sound");
				const { number, reply } = target;
				const link = await linkOf(number, FILE_WAIT_MS, ctx);
				const content = outgoing(name, data, caption, voice);
				const options = { expiration: reply.expiration };
				await link.postFile(reply.to, content, options);
				if (caption && "audio" in content) await link.post(reply.to, toWhatsApp(caption), options);
				return { chat: target.chat };
			},
		};
	});
}

function replyKey(number: NumberId, chat: string): string {
	return `${number}/${chat}`;
}

function decode(bytes: Uint8Array): string {
	return new TextDecoder().decode(bytes);
}

function sameServer(a: string, b: string): boolean {
	return URL.canParse(a) && URL.canParse(b) && new URL(a).origin === new URL(b).origin;
}

/** What a model's provider says of a failure may hold account details: a group is told only that there was one. */
export function answerText(end: RunEnded, direct: boolean): string {
	switch (end.kind) {
		case "answer":
			return toWhatsApp(end.text);
		case "failed":
			if (!direct) return "⚠️ No answer. Pi has the details.";
			return `⚠️ No answer (${end.reason}${end.detail ? `: ${end.detail}` : ""})`;
		case "quiet":
			return "";
	}
}

/**
 * Who wrote, as the agent sees it. People choose their WhatsApp names, so the name alone proves nothing: the owner is
 * marked by the bridge, and nobody's name keeps brackets or the word.
 */
export function authorName({ name, sender }: Pick<Incoming, "name" | "sender">, byOwner: boolean): string {
	const said = name
		.normalize("NFKC")
		.replace(/[\p{C}\p{Ps}\p{Pe}]+/gu, " ")
		.replace(/owner/gi, " ")
		.replace(/\s+/g, " ")
		.trim()
		.slice(0, 60);
	const shown = said || (sender.phone ? `+${sender.phone}` : "Someone");
	return `${shown} (${byOwner ? "owner, " : ""}WhatsApp)`;
}

function quoteText({ quote }: Incoming): string {
	if (!quote) return "";
	const who = quote.sender.phone ? `+${quote.sender.phone}` : "someone else";
	const lines = quote.text.split("\n").map((line) => `> ${line}`);
	return `[In reply to this message, by the sender's app from ${who}:]\n${lines.join("\n")}`;
}
