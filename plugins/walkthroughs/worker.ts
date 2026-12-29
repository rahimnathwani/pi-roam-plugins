// The agents' side: the tools that write a walkthrough, and what a mention of one tells the model.
import {
	agentTool,
	arr,
	bool,
	type Context,
	type Ctx,
	defineFacet,
	described,
	int,
	invalid,
	nul,
	num,
	obj,
	oneOf,
	opt,
	type PiRoamPrincipal,
	type Reference,
	type Static,
	str,
	union,
	until,
	Workspace,
	WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { chord, type ToolExecutionApi } from "@earendil-works/pi-roam/v1/worker";
import {
	answered,
	defineTool,
	getThingWith,
	MAKER_NOTE,
	makeAsAgents,
	type SessionObjects,
	thingTools,
	WORKSPACE_FROM,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { type Budget, thingMention } from "@earendil-works/pi-roam/v1/worker/mentions";
import {
	CODE_LINES_MAX,
	type Code,
	FIRST_VOICE,
	SLIDE_WORDS,
	SLIDES_PER_CALL,
	SlideId,
	type SlideText,
	Voice,
	WalkthroughId,
	WalkthroughKind,
} from "./contract.ts";
import { GUIDE, NEXT } from "./guide.ts";
import { secondsOf } from "./narration.ts";
import { serveOpenings } from "./opening.ts";
import { checkPictures } from "./pictures.ts";
import { withoutLostLinks } from "./slide-check.ts";

export default defineFacet((host, self) => {
	serveOpenings(host);
	thingTools(self, WalkthroughKind, {
		description:
			"Walkthroughs: slides with a voice that explains code, a change or an idea and points at what it talks about, " +
			"played beside the chat.",
		instructions: GUIDE,
		tools: ({ here }) => [make(here), add(), revise(), remove(), arrange(), finish(), read()],
	});
	thingMention(self, WalkthroughKind, { expand: told });
});

const Lines = obj({
	path: described(str({ min: 1, max: 1_000 }), "A file on the machine you work on, from your folder or absolute."),
	first: opt(described(int({ min: 1 }), "The first line to show (default 1).")),
	last: opt(
		described(int({ min: 1 }), `The last line to show, at most ${CODE_LINES_MAX} lines on (default: the end).`),
	),
});
type Lines = Static<typeof Lines>;

const NewSlide = obj({
	title: SLIDE_WORDS.title,
	body: opt(SLIDE_WORDS.body),
	code: opt(described(Lines, "Lines of a file to show, copied now.")),
	narration: SLIDE_WORDS.narration,
});
const NewSlides = arr(NewSlide, { min: 1, max: SLIDES_PER_CALL });

const WHICH = described(WalkthroughId, `From ${agentTool(Workspace.name, "things")} or make's answer.`);
const Done = obj({ done: bool() });
const seconds = described(int(), "About how long its narration is.");
const Written = arr(obj({ slide: SlideId, seconds }));
const lost = opt(
	described(arr(str()), "What the narrations point at that isn't there. These words are said without pointing."),
);

/** What the slides' narrations point at that isn't there, for the agent; nothing when all is well. */
const lostOf = (made: readonly { readonly lost: readonly string[] }[]): { lost?: string[] } => {
	const all = made.flatMap(({ lost }) => lost);
	return all.length === 0 ? {} : { lost: all };
};

function make(here: SessionObjects["here"]) {
	return defineTool({
		name: "make",
		description:
			"Makes a walkthrough: do this before you read up on the subject, with one opening slide written from the request " +
			"alone, since the person watches it while you prepare the rest. Unless a <walkthrough-started> block stands " +
			"beside the request: then it is made. It goes in your session, or in a place " +
			`(${WORKSPACE_FROM}). The person sees nothing until you show it: next, call ` +
			`${agentTool(Workspace.name, "open")}({ thing: walkthrough }), then add the other slides as \`next\` in the answer says. ${MAKER_NOTE}`,
		parameters: obj({
			workspace: opt(WorkspaceId),
			name: str({ min: 1, max: 200 }),
			voice: opt(described(Voice, `Only when the person asked for another than ${FIRST_VOICE}.`)),
			slides: opt(NewSlides),
		}),
		structuredOutputSchema: obj({ walkthrough: WalkthroughId, slides: Written, lost, next: str() }),
		execute: async ({ workspace, name, voice, slides = [] }, api, context) => {
			const made = (await written(slides, api, context)).map(withoutLostLinks);
			const texts = made.map(({ slide }) => slide);
			checkPictures([], texts, 0);
			const input = { slides: texts, ...(voice === undefined ? {} : { voice }) };
			return answered(
				await chord(async (ctx) => {
					const walkthrough = await makeAsAgents(here, workspace, WalkthroughKind, { name, input }, ctx);
					const held = await getThingWith(WalkthroughKind, walkthrough, "read", ctx);
					const { rows } = await until(held.slides, () => true, ctx);
					return {
						walkthrough,
						slides: rows.map(({ slide, narration }) => ({ slide, seconds: secondsOf(narration) })),
						...lostOf(made),
						next: NEXT,
					};
				}, context),
			);
		},
	});
}

function add() {
	return defineTool({
		name: "add",
		description:
			"Adds slides to a walkthrough, at its end or behind the slide `after`. Answers their ids in order, and " +
			"about how long each is.",
		parameters: obj({ walkthrough: WHICH, slides: NewSlides, after: opt(SlideId) }),
		structuredOutputSchema: obj({ slides: Written, lost }),
		execute: async ({ walkthrough, slides, after }, api, context) => {
			const made = (await written(slides, api, context)).map(withoutLostLinks);
			const texts = made.map(({ slide }) => slide);
			const place = after === undefined ? {} : { after };
			const added = await chord(async (ctx) => {
				const write = await writable(walkthrough, ctx);
				const { rows } = await until(write.slides, () => true, ctx);
				const at = after === undefined ? rows.length : rows.findIndex(({ slide }) => slide === after) + 1;
				checkPictures(rows, texts, at);
				return write.add({ slides: texts, ...place }, ctx);
			}, context);
			return answered({
				slides: added.map((slide, at) => ({ slide, seconds: secondsOf(texts[at]!.narration) })),
				...lostOf(made),
			});
		},
	});
}

function revise() {
	return defineTool({
		name: "revise",
		description:
			"Changes parts of a slide; what you leave out stays. `code: null` takes its code away. Give `code` again to " +
			"copy the lines as they are now.",
		parameters: obj({
			walkthrough: WHICH,
			slide: SlideId,
			title: opt(SLIDE_WORDS.title),
			body: opt(SLIDE_WORDS.body),
			code: opt(union([Lines, nul()])),
			narration: opt(SLIDE_WORDS.narration),
		}),
		structuredOutputSchema: Done,
		execute: async ({ walkthrough, slide, code, ...words }, api, context) => {
			const change = {
				...words,
				...(code === undefined ? {} : { code: code === null ? null : await linesOf(code, api, context) }),
			};
			await chord(async (ctx) => (await writable(walkthrough, ctx)).revise({ slide, change }, ctx), context);
			return answered({ done: true });
		},
	});
}

function remove() {
	return defineTool({
		name: "remove",
		description: "Removes a slide.",
		parameters: obj({ walkthrough: WHICH, slide: SlideId }),
		structuredOutputSchema: Done,
		execute: async ({ walkthrough, slide }, _api, context) => {
			await chord(async (ctx) => (await writable(walkthrough, ctx)).remove({ slide }, ctx), context);
			return answered({ done: true });
		},
	});
}

function arrange() {
	return defineTool({
		name: "arrange",
		description: "Puts a walkthrough's slides in `order`: every slide's id once.",
		parameters: obj({ walkthrough: WHICH, order: arr(SlideId) }),
		structuredOutputSchema: Done,
		execute: async ({ walkthrough, order }, _api, context) => {
			await chord(async (ctx) => (await writable(walkthrough, ctx)).arrange({ order }, ctx), context);
			return answered({ done: true });
		},
	});
}

function finish() {
	return defineTool({
		name: "finish",
		description: "Says that a walkthrough has all its slides, so nobody waits for more at its end.",
		parameters: obj({ walkthrough: WHICH }),
		structuredOutputSchema: Done,
		execute: async ({ walkthrough }, _api, context) => {
			await chord(async (ctx) => (await writable(walkthrough, ctx)).setFinished({ finished: true }, ctx), context);
			return answered({ done: true });
		},
	});
}

const ReadSlide = obj({
	slide: SlideId,
	title: str(),
	body: str(),
	code: union([obj({ path: str(), first: int(), text: str() }), nul()]),
	narration: str(),
	sound: described(oneOf("waiting", "ready", "failed"), "Whether its voice is made."),
	seconds: opt(num()),
});

function read() {
	return defineTool({
		name: "read",
		description: "Reads a walkthrough: its slides in order, their ids, and how long each is said.",
		parameters: obj({ walkthrough: WHICH }),
		structuredOutputSchema: obj({ voice: Voice, finished: bool(), slides: arr(ReadSlide) }),
		replay: "safe",
		execute: async ({ walkthrough }, _api, context) =>
			answered(
				await chord(async (ctx) => {
					const { voice, finished, slides } = await getThingWith(WalkthroughKind, walkthrough, "read", ctx);
					const { rows } = await until(slides, () => true, ctx);
					return {
						voice: voice.value,
						finished: finished.value,
						slides: rows.map(({ speech, ...slide }) => ({
							...slide,
							sound: speech.kind,
							...(speech.kind === "ready" ? { seconds: Math.round(speech.seconds) } : {}),
						})),
					};
				}, context),
			),
	});
}

const writable = (walkthrough: WalkthroughId, ctx: Ctx<PiRoamPrincipal>) =>
	getThingWith(WalkthroughKind, walkthrough, "write", ctx);

function written(
	slides: readonly Static<typeof NewSlide>[],
	api: ToolExecutionApi,
	context: Context,
): Promise<SlideText[]> {
	return Promise.all(
		slides.map(async ({ title, body = "", code, narration }) => ({
			title,
			body,
			code: code === undefined ? null : await linesOf(code, api, context),
			narration,
		})),
	);
}

/** The lines as they are now. */
async function linesOf({ path, first = 1, last }: Lines, { env }: ToolExecutionApi, context: Context): Promise<Code> {
	if (env === undefined) throw invalid("args", "walkthroughs: you work on no machine, so there is no file to show");
	const read = await env.readTextFile(path, context);
	if (!read.ok) throw invalid("args", `walkthroughs: ${path} can't be read: ${read.error.message}`);
	const lines = read.value.replace(/\r?\n$/, "").split(/\r?\n/);
	const shown = lines.slice(first - 1, last);
	if (shown.length === 0)
		throw invalid(
			"args",
			`walkthroughs: ${path} has ${lines.length} lines, none from ${first} to ${last ?? "its end"}`,
		);
	if (shown.length > CODE_LINES_MAX)
		throw invalid("args", `walkthroughs: that is ${shown.length} lines of ${path}; show ${CODE_LINES_MAX} at most`);
	const folder = `${env.cwd}/`;
	return { path: path.startsWith(folder) ? path.slice(folder.length) : path, first, text: shown.join("\n") };
}

/** A mentioned walkthrough as the model reads it: what each slide is about and what is said on it. */
async function told(
	walkthrough: Reference<typeof WalkthroughKind.contract>,
	budget: Budget,
	ctx: Ctx<PiRoamPrincipal>,
) {
	const read = withTicks(walkthrough, "read");
	if (read === undefined) return { kind: "unavailable" } as const;
	const { rows } = await until(read.slides, () => true, ctx);
	const kept: string[] = [];
	let bytes = 0;
	let lines = 0;
	for (const { slide, title, narration } of rows) {
		const text = `Slide ${slide}: ${title}\n${narration}\n`;
		bytes += Buffer.byteLength(text);
		lines += text.split("\n").length;
		if (bytes > budget.bytes || lines > budget.lines) break;
		kept.push(text);
	}
	const content = [{ type: "text" as const, text: kept.join("\n") }];
	const all = `${agentTool(WalkthroughKind.name, "read")} gives the slides whole`;
	const left = rows.length - kept.length;
	return { kind: "expanded", content, cut: left === 0 ? all : `${left} more slides; ${all}` } as const;
}
