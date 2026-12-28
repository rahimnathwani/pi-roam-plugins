// The mark on what the voice is talking about: a frame around lines of the code, words, or a node of a diagram, that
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
	useEffect(() => {
		const root = slide.current;
		if (root === null || target === undefined) return setBox(undefined);
		let shown = false;
		const place = () => {
			const found = boxOf(root, target);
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
	if (target.kind === "words") return nodeNamed(root, target.slug) ?? wordsIn(root, target.slug);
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

/** A diagram's node by its id in the source. */
function nodeNamed(root: HTMLElement, slug: string): DOMRect | undefined {
	return [...root.querySelectorAll<SVGElement>("svg [data-id]")]
		.find(({ dataset }) => slugOf(dataset.id ?? "") === slug)
		?.getBoundingClientRect();
}

/** What ends a word though no space stands there. */
const BLOCKS = "p, li, td, th, h1, h2, h3, h4, h5, h6, pre, tspan, text, figcaption, [data-line]";

/** Words that the slide shows; the whole node for the words of one. */
function wordsIn(root: HTMLElement, slug: string): DOMRect | undefined {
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
	return found && rectOf(texts, found);
}

function rectOf(texts: readonly { readonly node: Text; readonly start: number }[], { start, end }: Stretch): DOMRect {
	const at = (offset: number) => texts.findLast((text) => text.start <= offset)!;
	const [first, last] = [at(start), at(end - 1)];
	const node = first.node.parentElement?.closest("svg [data-id]");
	if (node) return node.getBoundingClientRect();
	const range = document.createRange();
	range.setStart(first.node, start - first.start);
	range.setEnd(last.node, end - last.start);
	return range.getBoundingClientRect();
}
