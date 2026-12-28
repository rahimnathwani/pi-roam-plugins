// The server's own object that gives the slides their sound (`narrator.ts`).
import { bytes, method, obj } from "@earendil-works/pi-roam/v1";
import { ClipId, NarratorStatus, SlideId, WalkthroughId } from "./contract.ts";
import { walkthroughsPlugin } from "./plugin.ts";

/** One per Pi: says one slide at a time, whichever walkthrough it is of. */
export const Narrator = walkthroughsPlugin.local("narrator", {
	version: 1,
	params: {},
	members: {
		status: NarratorStatus,
		clip: method(obj({ walkthrough: WalkthroughId, slide: SlideId }), obj({ clip: ClipId, mp3: bytes() })),
		/** Tries again to get the voice's model. */
		downloadAgain: method(),
		/** Removes a walkthrough's sound. */
		clear: method(obj({ walkthrough: WalkthroughId })),
	},
});
