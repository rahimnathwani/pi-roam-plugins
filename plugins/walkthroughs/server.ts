// The server facet: the store, the narrator, and the walkthrough kind over them.
import { callerKeyOf, contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import { Gives, Http, ServerRuntime, thingServer, WorkspaceKindOf } from "@earendil-works/pi-roam/v1/server";
import { FIRST_VOICE, WalkthroughKind } from "./contract.ts";
import { serveNarrator } from "./narrator.ts";
import { Narrator } from "./own.server.ts";
import { walkthroughsPlugin } from "./plugin.ts";
import { ask } from "./questions.ts";
import { serveStore, WalkthroughStore } from "./store.ts";

/** What a walkthrough shows between its last slide's removal and its own. */
const GONE = { voice: FIRST_VOICE, finished: true };

export default defineFacet((host) => {
	serveStore(host);
	serveNarrator(host);

	// The page plays the sound from memory, not from an address.
	contribute(host, walkthroughsPlugin.id("sound"), (self) => {
		self.contribute(Http, { csp: { "media-src": ["blob:"] } });
	});

	thingServer(host, WalkthroughKind, {
		implement: ({ thing: walkthrough, workspace, caller, self }) => {
			const store = self.get(WalkthroughStore, {});
			const narrator = self.get(Narrator, {});
			const settings = self.liveQuery(store.settings.of, { walkthrough }, { first: 1 });
			const given = self.get(Gives, { workspace, callerKey: callerKeyOf(caller) }).answers;
			const place = self.get(WorkspaceKindOf, { workspace }).kind;
			const runtime = self.registry(ServerRuntime);
			return {
				slides: () => self.list("slides", [[store.slides.of, { walkthrough }]]).value,
				voice: () => self.derive([settings], ([{ rows }]) => (rows[0] ?? GONE).voice),
				finished: () => self.derive([settings], ([{ rows }]) => (rows[0] ?? GONE).finished),
				narrator: () => narrator.status,
				clip: ({ slide }, ctx) => narrator.clip({ walkthrough, slide }, ctx),
				ask: async (question, ctx) => {
					const slide = await store.one({ walkthrough, slide: question.slide }, ctx);
					return ask({ host: runtime.value.host, workspace, walkthrough, given, place }, slide, question, ctx);
				},
				add: (args, ctx) => store.add({ walkthrough, ...args }, ctx),
				revise: (args, ctx) => store.revise({ walkthrough, ...args }, ctx),
				remove: (args, ctx) => store.remove({ walkthrough, ...args }, ctx),
				arrange: (args, ctx) => store.arrange({ walkthrough, ...args }, ctx),
				setFinished: (args, ctx) => store.setFinished({ walkthrough, ...args }, ctx),
				setVoice: (args, ctx) => store.setVoice({ walkthrough, ...args }, ctx),
				speakFailed: async (ctx) => {
					await store.speakFailed({ walkthrough }, ctx);
					return narrator.downloadAgain(ctx);
				},
			};
		},
		making: async ({ thing, input }, ctx) => {
			const { voice = FIRST_VOICE, slides = [] } = input;
			await (await ctx.get(WalkthroughStore, {})).make({ walkthrough: thing, voice, slides }, ctx);
		},
		deleted: async (thing, ctx) => {
			await (await ctx.get(WalkthroughStore, {})).clear({ walkthrough: thing }, ctx);
			await (await ctx.get(Narrator, {})).clear({ walkthrough: thing }, ctx);
		},
	});
});
