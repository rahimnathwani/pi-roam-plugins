// Whether a slide written by an agent works: its narration can be said, its links point at something the slide shows,
// and its pictures can be drawn. Refused with what to change, so the agent repairs the slide before anyone sees it.
import { invalid } from "@earendil-works/pi-roam/v1";
import { PeleError, render } from "pele";
import { CODE_LINES_MAX, type Code, type SlideText } from "./contract.ts";
import { labelOf, type Piece, piecesOf, readDrawing } from "./drawing.ts";
import { type Cue, findWords, paragraphsOf } from "./narration.ts";

const FENCE = /^ {0,3}(`{3,}|~{3,})[^\S\n]*([\w-]*)[^\n]*\n([\s\S]*?)^ {0,3}\1/gm;

/** How a Mermaid diagram starts. */
const DIAGRAM =
	/^\s*(?:flowchart|graph|sequenceDiagram|stateDiagram(?:-v2)?|classDiagram|erDiagram|xychart-beta|timeline|mindmap)\b/;

export function checkSlide(slide: SlideText): void {
	const wrong = (what: string) => invalid("args", `walkthroughs: slide ${JSON.stringify(slide.title)}: ${what}`);
	if (slide.code !== null && linesOf(slide.code).length > CODE_LINES_MAX)
		throw wrong(`its code has more than ${CODE_LINES_MAX} lines; show the ones that matter`);
	const paragraphs = paragraphsOf(slide.narration);
	if (!paragraphs.some(({ text }) => /[\p{Script=Latin}\p{Script=Greek}0-9]/u.test(text)))
		throw wrong("its narration has no words that the voice can say; it speaks English");
	for (const [, , language, source] of slide.body.matchAll(FENCE)) {
		// The page would show such a block as its source.
		if (DIAGRAM.test(language!) || (language === "" && DIAGRAM.test(source!)))
			throw wrong(
				"its diagram is not marked as one: start the block with ```mermaid, and the diagram on the next line",
			);
		if (language !== "mermaid") continue;
		const error = diagramError(source!);
		if (error !== undefined) throw wrong(`its Mermaid diagram can't be drawn: ${error}`);
	}
	for (const { kind, source } of piecesOf(slide.body)) {
		const read = kind === "drawing" ? readDrawing(source) : undefined;
		if (read?.kind === "broken") throw wrong(`its drawing can't be drawn: ${read.why}`);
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

/** The words that a piece of a slide's body shows. */
function shownOf({ kind, source }: Piece): string {
	// Where a link leads is not shown, and neither are the marks between the words.
	if (kind === "text") return source.replace(/\]\([^)]*\)/g, "] ");
	const read = readDrawing(source);
	return read.kind === "drawing" ? read.drawing.parts.map(labelOf).join("\n") : "";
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
		const shown = [title, ...piecesOf(body).map(shownOf), code?.text ?? ""];
		if (shown.some((text) => findWords(text, target.slug) !== undefined)) return undefined;
		return `its narration points at ${href}, but the slide shows no such words`;
	}
	if (code === null) return `its narration points at lines ${href}, but the slide has no \`code\``;
	const last = code.first + linesOf(code).length - 1;
	if (target.first >= code.first && target.last <= last && target.first <= target.last) return undefined;
	return `its narration points at lines ${href}, but its code is lines ${code.first}-${last}`;
}
