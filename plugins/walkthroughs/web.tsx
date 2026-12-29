// The page's side: the player, its keys, and how a walkthrough and a question about it show in a transcript.
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { command, MenuBookIcon, thingPage } from "@earendil-works/pi-roam/v1/web";
import { thingMention } from "@earendil-works/pi-roam/v1/web/mentions";
import { entryRenderer, SessionParts } from "@earendil-works/pi-roam/v1/web/transcript";
import { QuestionBody } from "./ask.tsx";
import { PLAYER_COMMANDS } from "./commands.ts";
import { QuestionEntry, WalkthroughKind, WalkthroughView } from "./contract.ts";
import { messages } from "./messages.ts";
import { SlideRoute } from "./route.ts";
import { startedPart } from "./started-commands.tsx";
import { walkthroughCards } from "./tool-cards.tsx";
import { PLAYER_READ, WalkthroughScreen } from "./walkthrough-view.tsx";

export default defineFacet((_host, self) => {
	thingPage(self, WalkthroughKind, {
		title: messages.message("kindTitle"),
		icon: MenuBookIcon,
		views: [
			{
				id: WalkthroughView,
				title: messages.message("view"),
				area: "main",
				component: WalkthroughScreen,
				read: PLAYER_READ,
				route: SlideRoute,
				// It plays on while another tab is shown.
				keepMounted: true,
			},
		],
	});
	thingMention(self, WalkthroughKind, { title: messages.message("kindTitle"), icon: MenuBookIcon });
	for (const each of PLAYER_COMMANDS) command(self, each);
	walkthroughCards(self);
	self.contribute(SessionParts, [startedPart]);
	entryRenderer(self, QuestionEntry, QuestionBody);
	self.contribute(Translations, messages.translations);
});
