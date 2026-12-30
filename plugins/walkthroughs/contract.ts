// The walkthrough kind (`rahimnathwani.walkthroughs.walkthrough`): slides an agent writes to explain something, each
// with a narration that a voice says while it points at the slide. The slides are text, kept in the store; the sound is
// made on the server after a slide is written (`narrator.ts`), so a walkthrough plays while its end is being written.
// Data only: every facet imports it.
import {
	arr,
	type Brand,
	bool,
	bytes,
	described,
	editor,
	type IdOf,
	int,
	listOf,
	lit,
	method,
	nul,
	num,
	obj,
	oneOf,
	opt,
	PersonId,
	participant,
	Session,
	SessionId,
	type Static,
	str,
	union,
	viewer,
} from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";
import { walkthroughsPlugin } from "./plugin.ts";

export { messages } from "./messages.ts";

export type SlideId = Brand<string, "rahimnathwani.walkthroughs.slide">;
export const SlideId = str<SlideId>({ min: 1, max: 64 });

/** One recording of one slide's narration. A slide said again gets another. */
export type ClipId = Brand<string, "rahimnathwani.walkthroughs.clip">;
export const ClipId = str<ClipId>({ min: 1, max: 64, pattern: "^[A-Za-z0-9-]+$" });

/** Who can say a walkthrough: Kokoro's American voices that sound best, by its own grades and by ear. */
export const VOICES = ["af_heart", "af_bella", "af_sarah", "am_michael", "am_fenrir", "am_puck"] as const;
export const Voice = oneOf(...VOICES);
export type Voice = Static<typeof Voice>;
export const FIRST_VOICE: Voice = "af_heart";

export const TITLE_MAX = 200;
export const BODY_MAX = 10_000;
/** About two and a half minutes of speech, whose sound (900 kB) still fits in one message to the page. */
export const NARRATION_MAX = 2_000;
export const CODE_MAX = 20_000;
export const CODE_LINES_MAX = 200;
export const SLIDES_MAX = 200;
export const SLIDES_PER_CALL = 20;
export const QUESTION_MAX = 4_000;

/** Lines of a file, as they were when the slide was written: a slide shows the same after the file changed. */
export const Code = obj({
	path: str({ min: 1, max: 1_000 }),
	/** The number of the first line. */
	first: int({ min: 1 }),
	text: str({ min: 1, max: CODE_MAX }),
});
export type Code = Static<typeof Code>;

const title = described(str({ min: 1, max: TITLE_MAX }), "One line: the slide's point, not its topic.");
const body = described(
	str({ max: BODY_MAX }),
	"What the slide shows, as Markdown: a ```mermaid diagram, an ```svg drawing, a table, `$maths$`, a short list, or a " +
		"fenced code sample (```diff for a change). Empty when the code or the title is enough.",
);
const narration = described(
	str({ min: 1, max: NARRATION_MAX }),
	"What the voice says, as plain paragraphs. `[words](#12-14)` points at lines of the slide's code and " +
		'`[words](#job-queue)` at the words "job queue" on the slide, while they are said.',
);

/** The parts of a slide that an agent writes; the lines of `code` are read for it. */
export const SLIDE_WORDS = { title, body, narration };
const SLIDE_TEXT = { ...SLIDE_WORDS, code: union([Code, nul()]) };

/** A slide as written. */
export const SlideText = obj(SLIDE_TEXT);
export type SlideText = Static<typeof SlideText>;

/** What changes of a slide; what is left out stays. */
export const SlideChange = obj({
	title: opt(title),
	body: opt(body),
	code: opt(union([Code, nul()])),
	narration: opt(narration),
});
export type SlideChange = Static<typeof SlideChange>;

/** A slide's sound: still to be made, there, or failed. */
export const Speech = union([
	obj({ kind: lit("waiting") }),
	obj({
		kind: lit("ready"),
		clip: ClipId,
		seconds: num(),
		/** For each paragraph of the narration, the second at which each of its words begins. */
		starts: arr(arr(num())),
	}),
	/** Pi's log says why. */
	obj({ kind: lit("failed") }),
]);
export type Speech = Static<typeof Speech>;

export const Slide = obj({ slide: SlideId, ...SLIDE_TEXT, speech: Speech });
export type Slide = Static<typeof Slide>;

/** The one voice of this Pi: `loading` while its model is downloaded, once. */
export const NarratorStatus = union([
	obj({ kind: lit("ready") }),
	obj({ kind: lit("loading"), loaded: int({ min: 0 }), total: int({ min: 1 }) }),
	/** The model didn't come; Pi's log says why. */
	obj({ kind: lit("failed") }),
]);
export type NarratorStatus = Static<typeof NarratorStatus>;

export const Question = obj({
	slide: SlideId,
	/** The paragraph of the narration the person stopped at, from 0. */
	paragraph: int({ min: 0 }),
	text: str({ min: 1, max: QUESTION_MAX }),
	/** The asker's own: a question sent twice with the same one is asked once. */
	requestId: str({ min: 1, max: 200 }),
});

/** A question as the transcript shows it. */
export type QuestionData = {
	readonly walkthrough: WalkthroughId;
	readonly name: string;
	readonly slide: SlideId;
	readonly title: string;
	readonly text: string;
};
export const QuestionEntry = walkthroughsPlugin.entry<QuestionData>("question");

export const WalkthroughView = walkthroughsPlugin.view("walkthrough");

export const WalkthroughKind = walkthroughsPlugin.thing("walkthrough", {
	version: 1,
	make: { atLeast: editor, for: "agents" },
	state: {
		/** In the order they play. */
		slides: listOf(Slide),
		voice: Voice,
		/** Whether its writer said that no more slides follow. */
		finished: bool(),
		narrator: NarratorStatus,
	},
	methods: {
		/** The sound of a slide, as MP3. */
		clip: method(obj({ slide: SlideId }), obj({ clip: ClipId, mp3: bytes() })),
		/** Asks the agent of the session the walkthrough is in, as the caller. */
		ask: method(Question),
		/** Adds slides behind `after`, or at the end. */
		add: method(obj({ slides: arr(SlideText, { min: 1, max: SLIDES_PER_CALL }), after: opt(SlideId) }), arr(SlideId)),
		revise: method(obj({ slide: SlideId, change: SlideChange })),
		remove: method(obj({ slide: SlideId })),
		/** Puts the slides in `order`, which names each of them once. */
		arrange: method(obj({ order: arr(SlideId, { max: SLIDES_MAX }) })),
		setFinished: method(obj({ finished: bool() })),
		/** Another voice says every slide again. */
		setVoice: method(obj({ voice: Voice })),
		/** Tries again to make the sound of the slides that failed. */
		speakFailed: method(),
	},
	ticks: {
		read: {
			label: messages.message("tickRead"),
			gives: ["slides", "voice", "finished", "narrator", "clip", "ask"],
			atLeast: viewer,
		},
		write: {
			label: messages.message("tickWrite"),
			gives: ["read", "add", "revise", "remove", "arrange", "setFinished", "setVoice", "speakFailed"],
			atLeast: participant,
		},
	},
	input: obj({ voice: opt(Voice), slides: opt(arr(SlideText, { max: SLIDES_PER_CALL })) }),
});

export type WalkthroughId = IdOf<typeof WalkthroughKind>;
export const WalkthroughId = str<WalkthroughId>();

/** The walkthrough that Pi has started because `person` asked for one (`opening.ts`). */
export const Started = obj({ walkthrough: WalkthroughId, person: PersonId });
export type Started = Static<typeof Started>;

/** What Pi has started in session `session`, for the pages that show it; its tick is the agent thing's Read. */
export const StartedWalkthroughs = walkthroughsPlugin.remote("started", {
	version: 1,
	params: { session: SessionId },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	state: { latest: union([Started, nul()]) },
	ticks: { read: { gives: ["latest"] } },
});
