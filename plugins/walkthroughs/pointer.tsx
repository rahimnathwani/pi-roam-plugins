// The mark on what the voice is talking about: a frame around lines of the code, words, or a part of a picture, that
// moves from one to the next and brings what it marks into view.
import { type RefObject, useEffect, useRef, useState } from "react";
import { findWords, type Stretch, slugOf, type Target } from "./narration.ts";
import styles from "./walkthrough.module.css";

interface Box {
	readonly x: number;
	readonly y: number;
	readonly width: number;
	readonly height: number;
}

/** Drawn inside `slide`, over everything in it. `target` keeps its identity while it stays the same. */
export function Pointer({
	slide,
	target,
}: {
	readonly slide: RefObject<HTMLElement | null>;
	readonly target: Target | undefined;
}) {
	const mark = useRef<HTMLDivElement>(null);
	const [box, setBox] = useState<Box>();
	/** A part of a picture stands out by itself (`build-up.ts`). */
	const [onPart, setOnPart] = useState(false);
	useEffect(() => {
		const root = slide.current;
		if (root === null || target === undefined) return setBox(undefined);
		let shown = false;
		const place = () => {
			const found = boxOf(root, target);
			setOnPart(target.kind === "words" && picturePart(root, target.slug) !== undefined);
			const from = root.getBoundingClientRect();
			const now = found && {
				x: found.x - from.x,
				y: found.y - from.y,
				width: found.width,
				height: found.height,
			};
			setBox((before) => (same(before, now) ? before : now));
			// Once: from then on the person scrolls.
			if (found !== undefined && !shown) bringIntoView(root, found);
			shown ||= found !== undefined;
		};
		place();
		// Diagrams and formulas are drawn a moment after the text, and a narrower pane moves everything.
		const resized = new ResizeObserver(place);
		resized.observe(root);
		const drawn = new MutationObserver((changes) => {
			if (changes.some(({ target }) => !mark.current?.contains(target))) place();
		});
		drawn.observe(root, { childList: true, subtree: true });
		return () => {
			resized.disconnect();
			drawn.disconnect();
		};
	}, [slide, target]);
	return (
		<div
			aria-hidden="true"
			className={styles.pointer}
			data-part={onPart ? "" : undefined}
			data-shown={box === undefined ? undefined : ""}
			ref={mark}
			style={
				box && { insetInlineStart: box.x, insetBlockStart: box.y, inlineSize: box.width, blockSize: box.height }
			}
		/>
	);
}

function same(a: Box | undefined, b: Box | undefined): boolean {
	return a?.x === b?.x && a?.y === b?.y && a?.width === b?.width && a?.height === b?.height;
}

/** Room above and below what is brought into view. */
const MARGIN = 24;

/** Scrolls what `slide` lies in to `box`; the mark itself is still on its way there. */
function bringIntoView(slide: HTMLElement, { y, height }: Box): void {
	const stage = slide.parentElement;
	if (stage === null) return;
	const view = stage.getBoundingClientRect();
	const above = y - MARGIN - view.top;
	const below = y + height + MARGIN - view.bottom;
	if (above < 0 || (below > 0 && height + 2 * MARGIN > view.height)) stage.scrollBy(0, above);
	else if (below > 0) stage.scrollBy(0, below);
}

function boxOf(root: HTMLElement, target: Target): Box | undefined {
	if (target.kind === "words")
		return picturePart(root, target.slug)?.getBoundingClientRect() ?? wordsIn(root, target.slug)?.box;
	const lines = [...root.querySelectorAll<HTMLElement>("[data-line]")].filter(({ dataset }) => {
		const line = Number(dataset.line);
		return line >= target.first && line <= target.last;
	});
	const [first, last] = [lines[0], lines.at(-1)];
	if (first === undefined || last === undefined) return undefined;
	const { x, y, width } = (first.closest("pre") ?? first).getBoundingClientRect();
	const top = first.getBoundingClientRect().y;
	return { x, y: Math.max(top, y), width, height: last.getBoundingClientRect().bottom - top };
}

/** What has parts that stand out by themselves: a diagram as Pi draws it, or a drawing (`drawing-view.tsx`). */
export const PICTURE = "svg.pele, [data-drawing]";

export type Part = HTMLElement | SVGElement;

/** The part of a picture that `slug` names: by its id in the source, else by the words on it. */
export function picturePart(root: HTMLElement, slug: string): Part | undefined {
	const pictures = [...root.querySelectorAll<Part>(PICTURE)];
	const named = pictures
		.flatMap((picture) => [...picture.querySelectorAll<Part>("[data-id]")])
		.find(({ dataset }) => slugOf(dataset.id ?? "") === slug);
	if (named !== undefined) return named;
	for (const picture of pictures) {
		const part = wordsIn(picture, slug)?.part;
		if (part !== undefined) return part;
	}
	return undefined;
}

/** What ends a word though no space stands there. */
const BLOCKS = "p, li, td, th, h1, h2, h3, h4, h5, h6, pre, tspan, text, figcaption, [data-line], [data-label]";

interface Words {
	readonly box: DOMRect;
	/** The part of a picture they stand on. */
	readonly part: Part | undefined;
}

/** The first place in `root` that shows the words of `slug`. */
function wordsIn(root: Element, slug: string): Words | undefined {
	const texts: { readonly node: Text; readonly start: number }[] = [];
	let all = "";
	let block: Element | null | undefined;
	const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
	for (let node = walker.nextNode() as Text | null; node !== null; node = walker.nextNode() as Text | null) {
		if (node.parentElement?.closest("[data-unmarked]")) continue;
		const own = node.parentElement?.closest(BLOCKS);
		if (own !== block) all += "\n";
		block = own;
		texts.push({ node, start: all.length });
		all += node.data;
	}
	const found = findWords(all, slug);
	return found && placeOf(texts, found);
}

function placeOf(texts: readonly { readonly node: Text; readonly start: number }[], { start, end }: Stretch): Words {
	const at = (offset: number) => texts.findLast((text) => text.start <= offset)!;
	const [first, last] = [at(start), at(end - 1)];
	const range = document.createRange();
	range.setStart(first.node, start - first.start);
	range.setEnd(last.node, end - last.start);
	const part = first.node.parentElement?.closest<Part>("svg.pele [data-id], [data-drawing] [data-id]") ?? undefined;
	return { box: range.getBoundingClientRect(), part };
}
