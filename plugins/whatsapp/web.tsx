// The number on the page. It is configuration: it has no view of its own, only its Settings.
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { ChatBubbleIcon, thingPage } from "@earendil-works/pi-roam/v1/web";
import { NumberKind } from "./contract.ts";
import { messages } from "./messages.ts";
import { NumberSettings, NumberStatusLine, SETTINGS_READ, STATUS_READ } from "./number-settings.tsx";

export default defineFacet((_host, self) => {
	thingPage(self, NumberKind, {
		title: messages.message("kindTitle"),
		icon: ChatBubbleIcon,
		views: [],
		configuration: true,
		settings: { component: NumberSettings, read: SETTINGS_READ },
		status: { component: NumberStatusLine, read: STATUS_READ },
	});
	self.contribute(Translations, messages.translations);
});
