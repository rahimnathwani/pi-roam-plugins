import { bool, map, method, nul, obj, PersonId, SessionId, str, union, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { Audience, NumberId, NumberState } from "./contract.ts";
import { Bridge, FileFields, RunEnded } from "./own.ts";
import { whatsappPlugin } from "./plugin.ts";

/** One per Pi: every linked number, its live connection, and the way of each message. */
export const WhatsAppBridge = whatsappPlugin.local("bridge", {
	version: 1,
	params: {},
	members: {
		numbers: map(obj(NumberState)),
		sessions: map(Bridge),
		made: method(obj({ number: NumberId, workspace: WorkspaceId, maker: PersonId })),
		setOwner: method(obj({ number: NumberId, owner: str() })),
		link: method(obj({ number: NumberId, phone: union([str(), nul()]) })),
		cancelLink: method(obj({ number: NumberId })),
		unlink: method(obj({ number: NumberId })),
		setEnabled: method(obj({ number: NumberId, enabled: bool() })),
		switchGroup: method(obj({ number: NumberId, chat: str(), on: bool() })),
		setAudience: method(obj({ number: NumberId, chat: str(), audience: Audience })),
		setSpeech: method(obj({ number: NumberId, url: str(), model: str(), key: str() })),
		removeSpeech: method(obj({ number: NumberId })),
		clear: method(obj({ number: NumberId })),
		ended: method(obj({ session: SessionId, end: RunEnded })),
		sendFile: method(obj({ session: SessionId, ...FileFields }), obj({ chat: str() })),
	},
});
