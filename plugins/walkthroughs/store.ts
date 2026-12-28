// The walkthroughs on the server: each one's settings and slides, the slides that wait for their sound, and every
// change. Any change of what a slide says makes its sound anew. It checks no caller: the things layer admits them.
import {
	arr,
	bool,
	EpochMs,
	epochNow,
	eq,
	type FacetHost,
	int,
	invalid,
	json,
	method,
	nul,
	obj,
	opt,
	type PiRoamPrincipal,
	queries,
	query,
	str,
	type Tx,
	union,
	uuidv7,
} from "@earendil-works/pi-roam/v1";
import {
	ClipId,
	Code,
	SLIDES_MAX,
	Slide,
	SlideChange,
	SlideId,
	SlideText,
	Speech,
	Voice,
	WalkthroughId,
} from "./contract.ts";
import { messages } from "./messages.ts";
import { walkthroughsPlugin } from "./plugin.ts";
import { checkSlide } from "./slide-check.ts";

const Settings = obj({ voice: Voice, finished: bool() });
const SLIDE_OF = { walkthrough: WalkthroughId, slide: SlideId };
const SlideOf = obj(SLIDE_OF);
/** What is to be said, and by whom. */
const Script = obj({ voice: Voice, narration: str() });

export const WalkthroughStore = walkthroughsPlugin.local("store", {
	version: 1,
	params: {},
	members: {
		settings: queries(Settings, { of: obj({ walkthrough: WalkthroughId }) }),
		/** A walkthrough's slides in the order they play. */
		slides: queries(Slide, { of: obj({ walkthrough: WalkthroughId }) }),
		/** The slides that wait for their sound, of every walkthrough, the longest waiting first. */
		waiting: queries(SlideOf, { all: obj({}) }),

		make: method(obj({ walkthrough: WalkthroughId, voice: Voice, slides: arr(SlideText) })),
		add: method(obj({ walkthrough: WalkthroughId, slides: arr(SlideText), after: opt(SlideId) }), arr(SlideId)),
		revise: method(obj({ ...SLIDE_OF, change: SlideChange })),
		remove: method(SlideOf),
		arrange: method(obj({ walkthrough: WalkthroughId, order: arr(SlideId) })),
		setFinished: method(obj({ walkthrough: WalkthroughId, finished: bool() })),
		setVoice: method(obj({ walkthrough: WalkthroughId, voice: Voice })),
		speakFailed: method(obj({ walkthrough: WalkthroughId })),
		clear: method(obj({ walkthrough: WalkthroughId })),

		one: method(SlideOf, Slide),
		/** The recordings its slides have. */
		clips: method(obj({ walkthrough: WalkthroughId }), arr(obj({ clip: ClipId }))),
		script: method(SlideOf, union([Script, nul()])),
		/** Keeps what came of saying `script`, unless the slide says something else by now; answers whether it did. */
		spoken: method(obj({ ...SLIDE_OF, script: Script, speech: Speech }), bool()),
		/** The recording `clip` is gone: its slide, if it has no other by now, waits for one. */
		lost: method(obj({ ...SLIDE_OF, clip: ClipId })),
	},
});

const Walkthroughs = walkthroughsPlugin.table("walkthroughs", {
	version: 1,
	columns: { walkthrough: WalkthroughId, voice: str<Voice>(), finished: bool() },
	key: ["walkthrough"],
});

const Slides = walkthroughsPlugin.table("slides", {
	version: 1,
	columns: {
		walkthrough: WalkthroughId,
		slide: str<SlideId>(),
		/** Its place, from 0. */
		position: int(),
		title: str(),
		body: str(),
		code: opt(json(Code, { version: 1 })),
		narration: str(),
		speech: json(Speech, { version: 1 }),
		/** Whether `speech` is waiting, and since when it is what it is. */
		waiting: bool(),
		since: EpochMs,
	},
	key: ["walkthrough", "slide"],
	indexes: { by_position: ["walkthrough", "position"], by_waiting: ["waiting", "since"] },
});

const WAITING: Speech = { kind: "waiting" };
const spoken = (speech: Speech) => ({ speech, waiting: speech.kind === "waiting", since: epochNow() });

export function serveStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(WalkthroughStore, (_params, self) => {
		const walkthroughs = self.table(Walkthroughs);
		const slides = self.table(Slides);

		const inOrder = (walkthrough: WalkthroughId) =>
			query(Slides)
				.where((row) => eq(row.walkthrough, walkthrough))
				.orderBy((row) => row.position, "asc");
		const all = async (tx: Tx, walkthrough: WalkthroughId) =>
			(await tx.page(slides, inOrder(walkthrough), SLIDES_MAX)).items;
		const known = async (tx: Tx, walkthrough: WalkthroughId, slide: SlideId) => {
			const row = await tx.get(slides, { walkthrough, slide });
			if (row === undefined) throw noSlide(slide);
			return row;
		};
		/** Writes `texts` behind the slide `after`, or at the end, and moves what follows. */
		const insert = async (
			tx: Tx,
			walkthrough: WalkthroughId,
			texts: readonly SlideText[],
			after: SlideId | undefined,
		): Promise<SlideId[]> => {
			for (const text of texts) checkSlide(text);
			const rows = await all(tx, walkthrough);
			if (rows.length + texts.length > SLIDES_MAX)
				throw invalid(
					"args",
					`walkthroughs: a walkthrough holds ${SLIDES_MAX} slides, this one has ${rows.length}`,
					{
						message: messages.message("full", SLIDES_MAX),
					},
				);
			const at = after === undefined ? rows.length : rows.findIndex(({ slide }) => slide === after) + 1;
			if (after !== undefined && at === 0) throw noSlide(after);
			rows.slice(at).forEach(({ slide }, index) => {
				tx.update(slides, { walkthrough, slide }, { position: at + texts.length + index });
			});
			return texts.map(({ code, ...text }, index) => {
				const slide = uuidv7() as SlideId;
				tx.put(slides, {
					walkthrough,
					slide,
					position: at + index,
					...text,
					...(code === null ? {} : { code }),
					...spoken(WAITING),
				});
				return slide;
			});
		};

		return {
			settings: self.queries(
				walkthroughs,
				{ map: ({ voice, finished }) => ({ voice, finished }), reads: ["voice", "finished"] },
				{
					of: ({ walkthrough }: { walkthrough: WalkthroughId }) =>
						query(Walkthroughs).where((row) => eq(row.walkthrough, walkthrough)),
				},
			),
			slides: self.queries(
				slides,
				{ map: slideOf, reads: ["slide", "title", "body", "code", "narration", "speech"] },
				{ of: ({ walkthrough }: { walkthrough: WalkthroughId }) => inOrder(walkthrough) },
			),
			waiting: self.queries(
				slides,
				{ map: ({ walkthrough, slide }) => ({ walkthrough, slide }), reads: ["walkthrough", "slide"] },
				{
					all: (_params: Record<never, never>) =>
						query(Slides)
							.where((row) => eq(row.waiting, true))
							.orderBy((row) => row.since, "asc"),
				},
			),

			make: ({ walkthrough, voice, slides: texts }, ctx) =>
				self.tx(async (tx) => {
					tx.put(walkthroughs, { walkthrough, voice, finished: false });
					await insert(tx, walkthrough, texts, undefined);
					return null;
				}, ctx),
			add: ({ walkthrough, slides: texts, after }, ctx) =>
				self.tx((tx) => insert(tx, walkthrough, texts, after), ctx),
			revise: ({ walkthrough, slide, change }, ctx) =>
				self.tx(async (tx) => {
					const before = await known(tx, walkthrough, slide);
					const after: SlideText = { ...slideOf(before), ...change };
					checkSlide(after);
					const { title, body, code, narration } = after;
					tx.put(slides, {
						walkthrough,
						slide,
						position: before.position,
						title,
						body,
						...(code === null ? {} : { code }),
						narration,
						...(narration === before.narration
							? { speech: before.speech, waiting: before.waiting, since: before.since }
							: spoken(WAITING)),
					});
					return null;
				}, ctx),
			remove: ({ walkthrough, slide }, ctx) =>
				self.tx(async (tx) => {
					const { position } = await known(tx, walkthrough, slide);
					tx.delete(slides, { walkthrough, slide });
					for (const row of await all(tx, walkthrough))
						if (row.position > position)
							tx.update(slides, { walkthrough, slide: row.slide }, { position: row.position - 1 });
					return null;
				}, ctx),
			arrange: ({ walkthrough, order }, ctx) =>
				self.tx(async (tx) => {
					const left = new Set((await all(tx, walkthrough)).map(({ slide }) => slide));
					order.forEach((slide, position) => {
						if (!left.delete(slide)) throw noSlide(slide);
						tx.update(slides, { walkthrough, slide }, { position });
					});
					if (left.size > 0)
						throw invalid("args", `walkthroughs: the order names every slide; missing: ${[...left].join(", ")}`);
					return null;
				}, ctx),
			setFinished: ({ walkthrough, finished }, ctx) =>
				self.tx(async (tx) => {
					tx.update(walkthroughs, { walkthrough }, { finished });
					return null;
				}, ctx),
			setVoice: ({ walkthrough, voice }, ctx) =>
				self.tx(async (tx) => {
					if ((await tx.get(walkthroughs, { walkthrough }))?.voice === voice) return null;
					tx.update(walkthroughs, { walkthrough }, { voice });
					for (const { slide } of await all(tx, walkthrough))
						tx.update(slides, { walkthrough, slide }, spoken(WAITING));
					return null;
				}, ctx),
			speakFailed: ({ walkthrough }, ctx) =>
				self.tx(async (tx) => {
					for (const { slide, speech } of await all(tx, walkthrough))
						if (speech.kind === "failed") tx.update(slides, { walkthrough, slide }, spoken(WAITING));
					return null;
				}, ctx),
			clear: ({ walkthrough }, ctx) =>
				self.tx(async (tx) => {
					tx.deleteWhere(slides, (row) => eq(row.walkthrough, walkthrough));
					tx.delete(walkthroughs, { walkthrough });
					return null;
				}, ctx),

			one: ({ walkthrough, slide }, ctx) => self.tx(async (tx) => slideOf(await known(tx, walkthrough, slide)), ctx),
			clips: ({ walkthrough }, ctx) =>
				self.tx(
					async (tx) =>
						(await all(tx, walkthrough)).flatMap(({ speech }) =>
							speech.kind === "ready" ? [{ clip: speech.clip }] : [],
						),
					ctx,
				),
			script: ({ walkthrough, slide }, ctx) =>
				self.tx(async (tx) => {
					const settings = await tx.get(walkthroughs, { walkthrough });
					const row = await tx.get(slides, { walkthrough, slide });
					if (settings === undefined || !row?.waiting) return null;
					return { voice: settings.voice, narration: row.narration };
				}, ctx),
			spoken: ({ walkthrough, slide, script, speech }, ctx) =>
				self.tx(async (tx) => {
					const settings = await tx.get(walkthroughs, { walkthrough });
					const row = await tx.get(slides, { walkthrough, slide });
					if (!row?.waiting || row.narration !== script.narration || settings?.voice !== script.voice)
						return false;
					tx.update(slides, { walkthrough, slide }, spoken(speech));
					return true;
				}, ctx),
			lost: ({ walkthrough, slide, clip }, ctx) =>
				self.tx(async (tx) => {
					const speech = (await tx.get(slides, { walkthrough, slide }))?.speech;
					if (speech?.kind === "ready" && speech.clip === clip)
						tx.update(slides, { walkthrough, slide }, spoken(WAITING));
					return null;
				}, ctx),
		};
	});
}

function slideOf(row: {
	readonly slide: SlideId;
	readonly title: string;
	readonly body: string;
	readonly code?: Code | undefined;
	readonly narration: string;
	readonly speech: Speech;
}): Slide {
	const { slide, title, body, code, narration, speech } = row;
	return { slide, title, body, code: code ?? null, narration, speech };
}

function noSlide(slide: SlideId) {
	return invalid("args", `walkthroughs: there is no slide ${slide}`, { message: messages.message("gone") });
}
