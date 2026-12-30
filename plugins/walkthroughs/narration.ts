// What a slide's narration says and points at. The page, the server and the voice read it through here, so they count
// the same words.
//
// Narration is plain text in paragraphs, with two marks: `code` in backticks, and a link that points at something on
// the slide while its words are said: `[takes the lock](#12-14)` at lines of the slide's code, or
// `[the queue](#job-queue)` at words the slide shows.

/** What a link points at: lines of the slide's code as numbered there, or words shown on the slide (`slugOf`). */
export type Target =
	| { readonly kind: "lines"; readonly first: number; readonly last: number }
	| { readonly kind: "words"; readonly slug: string };

/** A stretch of a paragraph's text. */
export interface Stretch {
	readonly start: number;
	readonly end: number;
}

/** Words that point at something while they are said. `href` is the target as written. */
export interface Cue extends Stretch {
	readonly href: string;
	readonly target: Target;
}

/** A paragraph as people read it (no marks), with what the marks said of it. */
export interface Paragraph {
	readonly text: string;
	readonly code: readonly Stretch[];
	readonly cues: readonly Cue[];
}

const MARK = /`([^`]+)`|\[((?:[^[\]`]|`[^`]*`)+)\]\(#([^()\s]*)\)|\*\*(?=\S)|(?<=\S)\*\*/g;

/** `source` in paragraphs. Whatever is no mark is text. */
export function paragraphsOf(source: string): Paragraph[] {
	return source
		.split(/\n[^\S\n]*\n/)
		.map((part) => paragraphOf(part.replace(/\s+/g, " ").trim()))
		.filter(({ text }) => text !== "");
}

function paragraphOf(source: string): Paragraph {
	let text = "";
	const code: Stretch[] = [];
	const cues: Cue[] = [];
	let from = 0;
	for (const { 0: whole, 1: codeText, 2: label, 3: slug, index } of source.matchAll(MARK)) {
		text += source.slice(from, index);
		from = index + whole.length;
		const start = text.length;
		if (codeText !== undefined) {
			text += codeText;
			code.push({ start, end: text.length });
		} else if (label !== undefined) {
			const inside = paragraphOf(label);
			text += inside.text;
			code.push(...inside.code.map((stretch) => ({ start: start + stretch.start, end: start + stretch.end })));
			cues.push({ start, end: text.length, href: `#${slug}`, target: targetOf(slug!) });
		}
	}
	return { text: text + source.slice(from), code, cues };
}

function targetOf(written: string): Target {
	const lines = /^L?(\d+)(?:-L?(\d+))?$/.exec(written);
	if (lines === null) return { kind: "words", slug: slugOf(written) };
	const first = Number(lines[1]);
	return { kind: "lines", first, last: Number(lines[2] ?? first) };
}

/** `text` as a link names it: its letters and digits in lower case, `-` for whatever is between them. */
export function slugOf(text: string): string {
	return text
		.toLowerCase()
		.replace(/[^\p{L}\p{N}]+/gu, "-")
		.replace(/^-|-$/g, "");
}

/** Where the words of `slug` stand in `text`, whole words only. */
export function findWords(text: string, slug: string): Stretch | undefined {
	if (slug === "") return undefined;
	// "The person's page" may be written `the-persons-page`.
	const words = slug
		.split("-")
		.map((word) => [...word].join("['’]?"))
		.join("[^\\p{L}\\p{N}]+");
	const found = new RegExp(`(?<![\\p{L}\\p{N}])${words}(?![\\p{L}\\p{N}])`, "iu").exec(text);
	return found === null ? undefined : { start: found.index, end: found.index + found[0].length };
}

/** The words a minute that the voice says, about. */
const PACE = 165;

/** About how long the voice takes for `narration`, before it has said it. */
export function secondsOf(narration: string): number {
	const words = paragraphsOf(narration).reduce((sum, { text }) => sum + text.split(/\s+/).length, 0);
	return Math.round((words / PACE) * 60);
}
