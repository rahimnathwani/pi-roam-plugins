// The one kind of the plugin: a WhatsApp number linked to Pi. Its login never appears in any of these members.
import {
	admin,
	arr,
	bool,
	editor,
	type IdOf,
	lit,
	method,
	nul,
	obj,
	oneOf,
	SessionId,
	type Static,
	str,
	union,
	viewer,
} from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";
import { whatsappPlugin } from "./plugin.ts";

/** Why a linked number stopped, or a link attempt ended. The page has the words for each. */
export const FailureReason = oneOf("logged-out", "replaced", "refused", "outdated", "expired", "secret", "error");
export type FailureReason = Static<typeof FailureReason>;

export const NumberStatus = union([
	obj({ kind: lit("off") }),
	/** Never linked, or unlinked. */
	obj({ kind: lit("unlinked") }),
	/** A link attempt is running; what to scan or type is in `pairing`. */
	obj({ kind: lit("linking") }),
	obj({ kind: lit("connecting") }),
	/** `restricted`: WhatsApp currently stops this number from starting chats or sending. */
	obj({ kind: lit("connected"), number: str(), restricted: bool() }),
	obj({ kind: lit("failed"), reason: FailureReason }),
]);
export type NumberStatus = Static<typeof NumberStatus>;

/** What links a phone right now: a QR code to scan, or a code to type into WhatsApp. */
export const Pairing = union([obj({ kind: lit("qr"), text: str() }), obj({ kind: lit("code"), code: str() }), nul()]);
export type Pairing = Static<typeof Pairing>;

/** Who the agent answers in a group. */
export const Audience = oneOf("owner", "everyone");
export type Audience = Static<typeof Audience>;

export const GroupChat = obj({
	chat: str(),
	name: str(),
	on: bool(),
	audience: Audience,
	session: union([SessionId, nul()]),
});
export type GroupChat = Static<typeof GroupChat>;

/** The server that turns voice notes into text; `key` says whether a key for it is saved. */
export const SpeechServer = obj({ url: str(), model: str(), key: bool() });

export const NumberState = {
	status: NumberStatus,
	pairing: Pairing,
	enabled: bool(),
	/** The owner's own WhatsApp number, digits only; empty until set. */
	owner: str(),
	/** False once WhatsApp said that it has no account with the owner's number. */
	ownerFound: bool(),
	/** The session of the owner's private chat, once there is one. */
	direct: union([SessionId, nul()]),
	groups: arr(GroupChat),
	speech: union([SpeechServer, nul()]),
};

/** A phone number in international form, digits only. */
export const PhoneNumber = str({ pattern: "^[1-9][0-9]{6,14}$" });
const Chat = str({ min: 1, max: 100 });

export const NumberKind = whatsappPlugin.thing("number", {
	version: 1,
	make: { atLeast: admin, for: "people" },
	placeAtLeast: { people: editor, agents: admin },
	state: NumberState,
	methods: {
		setOwner: method(obj({ owner: PhoneNumber })),
		/** Starts linking: with a QR code, or with a code for `phone`, the number being linked. */
		link: method(obj({ phone: union([PhoneNumber, nul()]) })),
		cancelLink: method(obj({})),
		/** Removes Pi from the number's linked devices and forgets its login. Groups and sessions stay. */
		unlink: method(obj({})),
		setEnabled: method(obj({ enabled: bool() })),
		switchGroup: method(obj({ chat: Chat, on: bool() })),
		setAudience: method(obj({ chat: Chat, audience: Audience })),
		/** No user name or password in `url`: everyone who may read the number sees it. An empty `key` keeps the saved one for the same server, and means none for another. */
		setSpeech: method(
			obj({
				url: str({ max: 500, pattern: "^https?://[^\\s/?#@]+(/[^\\s?#]*)?$" }),
				model: str({ min: 1, max: 200 }),
				key: str({ max: 1000 }),
			}),
		),
		removeSpeech: method(obj({})),
	},
	ticks: {
		read: {
			label: messages.message("tickRead"),
			gives: ["status", "enabled", "owner", "ownerFound", "direct", "groups", "speech"],
			atLeast: viewer,
		},
		// People only: an agent that could edit this could let strangers talk to it. `pairing` is here because whoever
		// scans the code decides which WhatsApp account Pi speaks as.
		edit: {
			label: messages.message("tickEdit"),
			for: "people",
			gives: [
				"read",
				"pairing",
				"setOwner",
				"link",
				"cancelLink",
				"unlink",
				"setEnabled",
				"switchGroup",
				"setAudience",
				"setSpeech",
				"removeSpeech",
			],
			atLeast: editor,
		},
	},
});

export type NumberId = IdOf<typeof NumberKind>;
export const NumberId = str<NumberId>();
