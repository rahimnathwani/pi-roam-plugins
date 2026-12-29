// Whether a slide written by an agent works: its narration can be said, its links point at something the slide shows,
// and its diagrams can be drawn. Refused with what to change, so the agent repairs the slide before anyone sees it.
import { invalid } from "@earendil-works/pi-roam/v1";
import { PeleError, render } from "pele";
import { CODE_LINES_MAX, type Code, type SlideText } from "./contract.ts";
import { type Cue, findWords, paragraphsOf } from "./narration.ts";

const FENCE = /^ {0,3}(`{3,}|~{3,})[^\S\n]*([\w-]*)[^\n]*\n([\s\S]*?)^ {0,3}\1/gm;

export function checkSlide(slide: SlideText): void {
	const wrong = (what: string) => invalid("args", `walkthroughs: slide ${JSON.stringify(slide.title)}: ${what}`);
	if (slide.code !== null && linesOf(slide.code).length > CODE_LINES_MAX)
		throw wrong(`its code has more than ${CODE_LINES_MAX} lines; show the ones that matter`);
	const paragraphs = paragraphsOf(slide.narration);
	if (!paragraphs.some(({ text }) => /[\p{Script=Latin}\p{Script=Greek}0-9]/u.test(text)))
		throw wrong("its narration has no words that the voice can say; it speaks English");
	for (const [, , language, source] of slide.body.matchAll(FENCE)) {
		if (language !== "mermaid") continue;
		const error = diagramError(source!);
		if (error !== undefined) throw wrong(`its Mermaid diagram can't be drawn: ${error}`);
	}
	for (const cue of paragraphs.flatMap(({ cues }) => cues)) {
		const error = cueError(cue, slide);
		if (error !== undefined) throw wrong(error);
	}
}

/**
 * `slide` without the links that point at nothing it shows, and what was wrong with each: its words are said all the
 * same, and while someone is waiting for the slide that is worth more than the pointer.
 */
export function withoutLostLinks(slide: SlideText): { readonly slide: SlideText; readonly lost: readonly string[] } {
	let { narration } = slide;
	const lost: string[] = [];
	for (const cue of paragraphsOf(narration).flatMap(({ cues }) => cues)) {
		const error = cueError(cue, slide);
		if (error === undefined) continue;
		lost.push(error);
		narration = narration.replaceAll(`](${cue.href})`, "](#)").replace(/\[([^\]]*)\]\(#\)/g, "$1");
	}
	return { slide: { ...slide, narration }, lost };
}

export function linesOf({ text }: Pick<Code, "text">): string[] {
	return text.split("\n");
}

function diagramError(source: string): string | undefined {
	try {
		render(source);
		return undefined;
	} catch (error) {
		if (error instanceof PeleError) return error.message;
		throw error;
	}
}

function cueError({ href, target }: Cue, { title, body, code }: SlideText): string | undefined {
	if (target.kind === "words") {
		// Where a link leads is not shown, and neither are the marks between the words.
		const shown = [title, body.replace(/\]\([^)]*\)/g, "] "), code?.text ?? ""];
		if (shown.some((text) => findWords(text, target.slug) !== undefined)) return undefined;
		return `its narration points at ${href}, but the slide shows no such words`;
	}
	if (code === null) return `its narration points at lines ${href}, but the slide has no \`code\``;
	const last = code.first + linesOf(code).length - 1;
	if (target.first >= code.first && target.last <= last && target.first <= target.last) return undefined;
	return `its narration points at lines ${href}, but its code is lines ${code.first}-${last}`;
}
