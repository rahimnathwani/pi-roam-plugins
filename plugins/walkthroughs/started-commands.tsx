// Brings the walkthrough that someone just asked for to the front of their page. Pi opens what agents show without
// going there, which on a phone is a tab in the background: nobody would know that it plays.
import type { SessionId } from "@earendil-works/pi-roam/v1";
import { MenuBookIcon, useHeld, useMe, useNarrowViewport } from "@earendil-works/pi-roam/v1/web";
import { type SessionPart, sidePart, useSessionSide } from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect, useEffectEvent, useRef } from "react";
import { messages, StartedWalkthroughs, type WalkthroughId } from "./contract.ts";
import { madeJustNow } from "./made.ts";
import { walkthroughsWeb } from "./web-plugin.ts";

/** Beside a session's conversation, as a side entry's commands; it draws nothing. */
export const startedPart: SessionPart = sidePart({
	token: walkthroughsWeb.sidePart<undefined>("started"),
	title: messages.message("kindTitle"),
	icon: MenuBookIcon,
	component: () => null,
	opens: "open",
	commands: StartedCommands,
});

function StartedCommands({ session }: { readonly session: SessionId }): null {
	const side = useSessionSide();
	const me = useMe();
	const narrow = useNarrowViewport();
	const hold = useHeld(StartedWalkthroughs, { session }, ["latest"]);
	const latest = hold.kind === "ready" ? hold.held.data.latest : null;
	const mine =
		latest !== null && me?.kind === "person" && latest.person === me.person ? latest.walkthrough : undefined;
	const opened = useRef<WalkthroughId>(undefined);
	const open = useEffectEvent((walkthrough: WalkthroughId) => {
		if (opened.current === walkthrough || !madeJustNow(walkthrough)) return;
		opened.current = walkthrough;
		// Beside the chat it is in sight, and the keyboard stays with what the person writes.
		side?.open(walkthrough, { focus: narrow });
	});
	useEffect(() => {
		if (mine !== undefined) open(mine);
	}, [mine]);
	return null;
}
