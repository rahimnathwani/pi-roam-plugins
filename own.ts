// The two directions of the bridge. A session's own worker reports answers and files to the server; the server alone
// asks a worker to run a chat command and where its agent works.
import {
	bytes,
	lit,
	method,
	nul,
	obj,
	oneOf,
	opt,
	Server,
	Session,
	SessionId,
	type Static,
	str,
	union,
} from "@earendil-works/pi-roam/v1";
import { Location } from "@earendil-works/pi-roam/v1/harness";
import { Audience } from "./contract.ts";
import { whatsappPlugin } from "./plugin.ts";

/** The chat a session is bridged to. `audience` is null for the owner's private chat. */
export const Bridge = obj({ chat: str(), name: str(), audience: union([Audience, nul()]) });
export type Bridge = Static<typeof Bridge>;

export const RunEnded = union([
	obj({ kind: lit("answer"), text: str() }),
	obj({ kind: lit("quiet") }),
	obj({ kind: lit("failed"), reason: str({ max: 100 }), detail: str({ max: 2000 }) }),
]);
export type RunEnded = Static<typeof RunEnded>;

/** The largest file taken from or sent to a chat. */
export const FILE_BYTES_MAX = 50 * 1024 * 1024;
export const FileFields = {
	name: str({ min: 1, max: 300 }),
	data: bytes({ max: FILE_BYTES_MAX }),
	caption: opt(str({ max: 1024 })),
	voice: opt(lit(true)),
};

export const WhatsAppRelay = whatsappPlugin.remote("relay", {
	version: 1,
	params: { session: SessionId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { bridge: union([Bridge, nul()]) },
	methods: {
		ended: method(RunEnded),
		sendFile: method(obj(FileFields), obj({ chat: str() })),
	},
});

/** The commands a session's worker runs. `/new` is the server's: it changes which session a chat has. */
export const WORKER_COMMANDS = ["stop", "status", "compact"] as const;
export type WorkerCommand = (typeof WORKER_COMMANDS)[number];
export const COMMANDS = ["new", "help", ...WORKER_COMMANDS] as const;
export type Command = (typeof COMMANDS)[number];

export const WhatsAppWorker = whatsappPlugin.remote("worker", {
	version: 1,
	params: { session: SessionId },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	methods: {
		command: method(obj({ command: oneOf(...WORKER_COMMANDS) }), obj({ text: str() })),
		location: method(obj({}), union([Location, nul()])),
	},
});

/** What `/stop` answers when there is nothing to stop. */
export const NOTHING_RUNS = "Nothing is running.";
