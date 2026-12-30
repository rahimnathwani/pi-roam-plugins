// A drawing on a slide: an ```svg block that an agent writes, for what a diagram can't show, such as a candle cut open.
// It is read here into the few shapes a drawing needs, and only those reach the page: no script, no style, no address.
// Each part has a name, the id of its group, by which the voice points at it and the page labels it. The server checks
// a drawing and the page draws it through the same code, so what passes is what is shown.
import { findWords, slugOf } from "./narration.ts";

/** An element of the drawing, with the attributes it may have. */
export interface Shape {
	readonly name: string;
	readonly attributes: Readonly<Record<string, string>>;
	/** The part it is, if the voice can point at it. */
	readonly part: string | undefined;
	/** Whether it is an arrow along which something moves. */
	readonly flows: boolean;
	readonly inside: readonly Shape[];
}

export interface Rect {
	readonly x: number;
	readonly y: number;
	readonly width: number;
	readonly height: number;
}

export interface Drawing {
	readonly view: Rect;
	readonly shapes: readonly Shape[];
	/** The names of its parts, each once, from back to front. */
	readonly parts: readonly string[];
}

export type DrawingRead =
	| { readonly kind: "drawing"; readonly drawing: Drawing }
	/** `why` is for the agent that wrote it. */
	| { readonly kind: "broken"; readonly why: string };

const FIGURES = new Set(["path", "rect", "circle", "ellipse", "line", "polyline", "polygon"]);
/** What others refer to by its id, so its id is no part's name. */
const REFERRED = new Set(["linearGradient", "radialGradient", "clipPath"]);
const ELEMENTS = new Set([...FIGURES, ...REFERRED, "g", "defs", "stop"]);
const ATTRIBUTES = new Set(
	(
		"d x y width height rx ry cx cy r x1 y1 x2 y2 fx fy points transform offset gradientUnits gradientTransform " +
		"spreadMethod clipPathUnits fill fill-opacity fill-rule clip-rule clip-path stroke stroke-width stroke-linecap " +
		"stroke-linejoin stroke-dasharray stroke-opacity opacity stop-color stop-opacity"
	).split(" "),
);
/** Numbers, names of colors and functions of them. An address has a `:`, a `/` or an escape in it. */
const VALUE = /^[\w\s.,#%()+-]*$/;
const REFERENCE = /^url\(#[\w-]+\)$/;
/** Deeper than any drawing is. */
const DEPTH_MAX = 20;

const TAG =
	/<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<![^<>]*>|<(\/?)([\w:-]+)((?:\s+[\w:-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>/g;
const ATTRIBUTE = /([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;

interface Open {
	readonly name: string;
	/** What it holds; `undefined` in an element that is left out, with all that is in it. */
	readonly inside: Shape[] | undefined;
}

export function readDrawing(source: string): DrawingRead {
	const broken = (why: string): DrawingRead => ({ kind: "broken", why });
	const open: Open[] = [];
	const shapes: Shape[] = [];
	let view: Rect | undefined;
	let from = 0;
	let closed = false;
	for (const { 0: tag, 1: end, 2: name, 3: written, 4: alone, index } of source.matchAll(TAG)) {
		if (source.slice(from, index).includes("<")) return broken(unreadable(source.slice(from, index)));
		from = index + tag.length;
		if (name === undefined) continue;
		if (closed) return broken("something follows its </svg>");
		if (end !== "") {
			const last = open.pop();
			if (last?.name !== name) return broken(`</${name}> closes nothing${last ? `: <${last.name}> is open` : ""}`);
			closed = open.length === 0;
			continue;
		}
		const attributes = attributesOf(written!);
		const around = open.at(-1);
		if (around === undefined) {
			if (name !== "svg") return broken("it doesn't begin with <svg>");
			view = viewOf(attributes);
			if (view === undefined) return broken('its <svg> needs a viewBox, such as viewBox="0 0 400 300"');
			if (alone !== "") return broken("it has no shapes");
			open.push({ name, inside: shapes });
			continue;
		}
		if (open.length > DEPTH_MAX) return broken(`its groups are more than ${DEPTH_MAX} deep`);
		const shape = around.inside && ELEMENTS.has(name) ? shapeOf(name, attributes) : undefined;
		if (shape !== undefined) around.inside!.push(shape.shape);
		if (alone === "") open.push({ name, inside: shape?.inside });
	}
	if (source.slice(from).includes("<")) return broken(unreadable(source.slice(from)));
	if (view === undefined) return broken("it doesn't begin with <svg>");
	if (!closed) return broken(`its <${open.at(-1)!.name}> isn't closed`);
	const all = everyOf(shapes);
	if (!all.some(({ name }) => FIGURES.has(name))) return broken("it has no shapes");
	const parts = [...new Set(all.flatMap(({ part }) => part ?? []))];
	if (parts.length === 0) return broken('none of its parts has a name: write <g id="its-name"> around each');
	return { kind: "drawing", drawing: { view, shapes, parts } };
}

const unreadable = (text: string) => `this can't be read: ${JSON.stringify(text.trim().slice(0, 60))}`;

function attributesOf(written: string): ReadonlyMap<string, string> {
	return new Map(
		Array.from(written.matchAll(ATTRIBUTE), ([, name, double, single]) => [name!, double ?? single ?? ""]),
	);
}

function viewOf(attributes: ReadonlyMap<string, string>): Rect | undefined {
	const numbers = (attributes.get("viewBox") ?? "")
		.trim()
		.split(/[\s,]+/)
		.map(Number);
	const [x, y, width, height] = numbers;
	if (numbers.length !== 4 || !numbers.every(Number.isFinite) || width! <= 0 || height! <= 0) return undefined;
	return { x: x!, y: y!, width: width!, height: height! };
}

function shapeOf(
	name: string,
	written: ReadonlyMap<string, string>,
): { readonly shape: Shape; readonly inside: Shape[] } {
	const kept = [...written].filter(
		([key, value]) => ATTRIBUTES.has(key) && VALUE.test(value) && (!/url/i.test(value) || REFERENCE.test(value)),
	);
	const id = written.get("id") ?? "";
	const isReferred = REFERRED.has(name);
	const inside: Shape[] = [];
	const shape = {
		name,
		attributes: Object.fromEntries([...kept, ...(isReferred && /^[\w-]+$/.test(id) ? [["id", id]] : [])]),
		part: isReferred || name === "defs" || name === "stop" ? undefined : slugOf(id) || undefined,
		flows: FIGURES.has(name) && /\bflow\b/.test(written.get("class") ?? ""),
		inside,
	};
	return { shape, inside };
}

/** `shapes` and all that is in them. */
export function everyOf(shapes: readonly Shape[]): Shape[] {
	return shapes.flatMap((shape) => [shape, ...everyOf(shape.inside)]);
}

/** What stands on a part's label: "wax-pool" is "Wax pool". */
export function labelOf(part: string): string {
	const words = part.replaceAll("-", " ");
	return words.charAt(0).toUpperCase() + words.slice(1);
}

/** The part that `slug` names: whole, or by words of its name. */
export function partNamed(parts: readonly string[], slug: string): string | undefined {
	return parts.find((part) => part === slug) ?? parts.find((part) => findWords(part, slug) !== undefined);
}

/** What a slide's body is made of: Markdown, and the drawings in it. */
export type Piece = { readonly kind: "text" | "drawing"; readonly source: string };

const DRAWING = /^ {0,3}(`{3,}|~{3,})[^\S\n]*svg\b[^\n]*\n([\s\S]*?)^ {0,3}\1[^\S\n]*$/gim;

export function piecesOf(body: string): Piece[] {
	const pieces: Piece[] = [];
	let from = 0;
	for (const { 0: whole, 2: source, index } of body.matchAll(DRAWING)) {
		pieces.push({ kind: "text", source: body.slice(from, index) }, { kind: "drawing", source: source! });
		from = index + whole.length;
	}
	pieces.push({ kind: "text", source: body.slice(from) });
	return pieces.filter(({ source }) => source.trim() !== "");
}
