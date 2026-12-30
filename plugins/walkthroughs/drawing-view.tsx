// A drawing on its slide: the shapes on a light card, whatever the theme, since models color for paper; and beside it the
// names of the parts the voice points at, each with a line to its part.
import {
	type CSSProperties,
	createElement,
	type ReactNode,
	useId,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { type Drawing, everyOf, labelOf, type Rect, readDrawing, type Shape } from "./drawing.ts";
import { type Place, placeLabels } from "./label-places.ts";
import styles from "./walkthrough.module.css";

/** What a flow without a color gets: water, air and current are drawn so. */
const FLOW = "#2f7fb5";
/** Around what is drawn, in the drawing's own measure. */
const MARGIN = 14;
/** Between two labels, and between a label and its line. */
const GAP = 6;
/** The points looked at in each direction, for one where a part can be seen. */
const STEPS = 11;

interface Point {
	readonly x: number;
	readonly y: number;
}

/** Where the drawing's parts are, in its own measure. */
interface Layout {
	/** What of the drawing is shown: without the empty paper around it. */
	readonly view: Rect;
	readonly at: ReadonlyMap<string, Point>;
}

/** The figure's size in pixels, and the heights of its labels. */
interface Size {
	readonly width: number;
	readonly height: number;
	readonly labels: ReadonlyMap<string, number>;
}

/** `labelled` are the parts that get a label. */
export function DrawingFigure({
	source,
	labelled,
}: {
	readonly source: string;
	readonly labelled: (parts: readonly string[]) => readonly string[];
}) {
	const read = useMemo(() => readDrawing(source), [source]);
	return read.kind === "broken" ? null : <Figure drawing={read.drawing} labelled={labelled(read.drawing.parts)} />;
}

function Figure({ drawing, labelled }: { readonly drawing: Drawing; readonly labelled: readonly string[] }) {
	const prefix = useId();
	const figure = useRef<HTMLElement>(null);
	const paper = useRef<SVGSVGElement>(null);
	const [layout, setLayout] = useState<Layout>();
	const [size, setSize] = useState<Size>();
	useLayoutEffect(() => {
		if (paper.current !== null) setLayout(layoutOf(paper.current, drawing));
	}, [drawing]);
	useLayoutEffect(() => {
		const [root, sheet] = [figure.current, paper.current];
		if (root === null || sheet === null) return;
		const measure = () => {
			const labels = [...root.querySelectorAll<HTMLElement>("[data-label]")];
			const { width, height } = sheet.getBoundingClientRect();
			setSize({ width, height, labels: new Map(labels.map((each) => [each.dataset.id!, each.offsetHeight])) });
		};
		measure();
		const resized = new ResizeObserver(measure);
		for (const each of [root, sheet]) resized.observe(each);
		return () => resized.disconnect();
	}, []);

	const { view, at } = layout ?? { view: drawing.view, at: new Map<string, Point>() };
	const colors = [...new Set(everyOf(drawing.shapes).flatMap((shape) => (shape.flows ? [colorOf(shape)] : [])))];
	const onPaper = ({ x, y }: Point): Point => ({
		x: ((x - view.x) / view.width) * (size?.width ?? 0),
		y: ((y - view.y) / view.height) * (size?.height ?? 0),
	});
	const named = labelled.flatMap((part) => {
		const point = at.get(part);
		return point === undefined ? [] : [{ part, ...onPaper(point), height: size?.labels.get(part) ?? 0 }];
	});
	const places = new Map(
		size === undefined ? [] : placeLabels(named, size.width, size.height, GAP).map((place) => [place.part, place]),
	);
	return (
		<figure
			className={styles.drawing}
			data-drawing=""
			ref={figure}
			style={{ "--aspect": view.width / view.height } as CSSProperties}
		>
			<svg
				aria-hidden="true"
				className={styles.paper}
				ref={paper}
				style={{ aspectRatio: `${view.width} / ${view.height}` }}
				viewBox={`${view.x} ${view.y} ${view.width} ${view.height}`}
			>
				<defs>
					{colors.map((color, index) => (
						<marker
							id={`${prefix}arrow${index}`}
							key={color}
							markerHeight="3.4"
							markerWidth="3.4"
							orient="auto"
							refX="5"
							refY="5"
							viewBox="0 0 10 10"
						>
							<path d="M0 0 L10 5 L0 10 z" fill={color} />
						</marker>
					))}
				</defs>
				{drawing.shapes.map((shape, index) => drawn(shape, index, prefix, colors))}
			</svg>
			{size === undefined ? null : (
				<svg aria-hidden="true" className={styles.lines} height={size.height} width={size.width}>
					{named.map(({ part, x, y }) => (
						<g data-id={part} key={part}>
							<path d={lineTo({ x, y }, places.get(part)!, size.width)} />
							<circle cx={x} cy={y} r="3.5" />
						</g>
					))}
				</svg>
			)}
			{labelled.map((part) => {
				const place = places.get(part);
				return (
					<span
						className={styles.label}
						data-id={part}
						data-label={place?.side ?? "right"}
						key={part}
						style={{ insetBlockStart: place?.y ?? 0 }}
					>
						{labelOf(part)}
					</span>
				);
			})}
		</figure>
	);
}

/** From a label, straight out of its column, to the point it names. */
function lineTo({ x, y }: Point, { side, y: from }: Place, width: number): string {
	const edge = side === "left" ? -GAP : width + GAP;
	const bend = side === "left" ? 8 : width - 8;
	return `M${edge} ${from} L${bend} ${from} L${x} ${y}`;
}

const colorOf = ({ attributes }: Shape) => attributes.stroke ?? FLOW;

function drawn(shape: Shape, key: number, prefix: string, colors: readonly string[]): ReactNode {
	const { name, attributes, part, flows, inside } = shape;
	const own = Object.fromEntries(
		Object.entries(attributes).map(([attribute, value]) => [
			attribute.replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase()),
			attribute === "id" ? prefix + value : value.replace(/^url\(#/, `url(#${prefix}`),
		]),
	);
	const flow = flows
		? {
				className: styles.flow,
				fill: "none",
				stroke: colorOf(shape),
				strokeWidth: attributes["stroke-width"] ?? "4",
				strokeDasharray: "9 6",
				markerEnd: `url(#${prefix}arrow${colors.indexOf(colorOf(shape))})`,
			}
		: {};
	return createElement(
		name,
		{ ...own, ...flow, key, ...(part === undefined ? {} : { "data-id": part }) },
		...inside.map((each, index) => drawn(each, index, prefix, colors)),
	);
}

function layoutOf(paper: SVGSVGElement, { view, parts }: Drawing): Layout {
	const shapes = [...paper.querySelectorAll<SVGGeometryElement>(":scope > :not(defs), :scope > g *")]
		.filter((each) => each instanceof SVGGeometryElement && each.closest("defs, clipPath") === null)
		.map((shape) => new Seen(shape, paper));
	const at = new Map(
		parts.flatMap((part) => {
			const own = shapes.filter(({ shape }) => shape.closest(`[data-id="${part}"]`) !== null);
			const point = pointOn(own, shapes);
			return point === undefined ? [] : [[part, point] as const];
		}),
	);
	return { view: cropped(around(shapes.map(({ box }) => box)), view), at };
}

/** A shape and where it is, in the drawing's measure whatever groups move it. */
class Seen {
	readonly shape: SVGGeometryElement;
	readonly box: Rect;
	readonly #toPaper: DOMMatrix;
	readonly #filled: boolean;

	constructor(shape: SVGGeometryElement, paper: SVGSVGElement) {
		this.shape = shape;
		this.#toPaper = paper.getScreenCTM()!.inverse().multiply(shape.getScreenCTM()!);
		this.#filled = getComputedStyle(shape).fill !== "none";
		const { x, y, width, height } = shape.getBBox();
		const corners = [
			[x, y],
			[x + width, y],
			[x, y + height],
			[x + width, y + height],
		].map(([x, y]) => new DOMPoint(x, y).matrixTransform(this.#toPaper));
		this.box = around(corners.map(({ x, y }) => ({ x, y, width: 0, height: 0 })));
	}

	covers({ x, y }: Point): boolean {
		const { box } = this;
		const near = 8;
		if (x < box.x - near || y < box.y - near || x > box.x + box.width + near || y > box.y + box.height + near)
			return false;
		const point = new DOMPoint(x, y).matrixTransform(this.#toPaper.inverse());
		return (this.#filled && this.shape.isPointInFill(point)) || this.shape.isPointInStroke(point);
	}

	/** Points on its line, for one too thin for a grid to meet. */
	along(): Point[] {
		const length = this.shape.getTotalLength();
		return Array.from({ length: STEPS }, (_, step) =>
			this.shape.getPointAtLength((length * step) / (STEPS - 1)).matrixTransform(this.#toPaper),
		);
	}
}

/** The point nearest the middle of a part, `own`, where nothing of the drawing, `all`, covers it. */
function pointOn(own: readonly Seen[], all: readonly Seen[]): Point | undefined {
	if (own.length === 0) return undefined;
	const box = around(own.map(({ box }) => box));
	const middle = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
	const step = (at: number) => (at + 0.5) / STEPS;
	const grid = Array.from({ length: STEPS * STEPS }, (_, at) => ({
		x: box.x + box.width * step(at % STEPS),
		y: box.y + box.height * step(Math.floor(at / STEPS)),
	}));
	const far = ({ x, y }: Point) => Math.hypot(x - middle.x, y - middle.y);
	const isSeen = (point: Point) => {
		const top = all.findLast((each) => each.covers(point));
		return top !== undefined && own.includes(top);
	};
	return (
		[middle, ...grid, ...own.flatMap((each) => each.along())].toSorted((a, b) => far(a) - far(b)).find(isSeen) ??
		middle
	);
}

function around(boxes: readonly Rect[]): Rect {
	const x = Math.min(...boxes.map((box) => box.x));
	const y = Math.min(...boxes.map((box) => box.y));
	return {
		x,
		y,
		width: Math.max(...boxes.map((box) => box.x + box.width)) - x,
		height: Math.max(...boxes.map((box) => box.y + box.height)) - y,
	};
}

/** `view` without what is empty around `content`. */
function cropped(content: Rect, view: Rect): Rect {
	const x = Math.max(view.x, content.x - MARGIN);
	const y = Math.max(view.y, content.y - MARGIN);
	const width = Math.min(view.x + view.width, content.x + content.width + MARGIN) - x;
	const height = Math.min(view.y + view.height, content.y + content.height + MARGIN) - y;
	return width > 0 && height > 0 ? { x, y, width, height } : view;
}
