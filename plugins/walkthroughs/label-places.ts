// Where the labels of a drawing stand: in a column on either side of it, each as near as it can be to the height of what
// it names, so that no label covers the drawing or another.

/** What a label names, by the point its line leads to, and how much room the label takes. */
export interface Named {
	readonly part: string;
	readonly x: number;
	readonly y: number;
	readonly height: number;
}

export interface Place {
	readonly part: string;
	readonly side: "left" | "right";
	/** The middle of the label. */
	readonly y: number;
}

/** How far from the drawing's middle a point has to be to belong to a side, as a share of the width. */
const CLEAR = 0.1;

/** Places for `named` beside a drawing `width` wide, between 0 and `height`, with `gap` between two labels. */
export function placeLabels(named: readonly Named[], width: number, height: number, gap: number): Place[] {
	const sides = { left: [] as Named[], right: [] as Named[] };
	const middle: Named[] = [];
	for (const one of named) {
		const off = one.x / width - 0.5;
		if (Math.abs(off) < CLEAR) middle.push(one);
		else sides[off < 0 ? "left" : "right"].push(one);
	}
	const taken = (side: readonly Named[]) => side.reduce((sum, one) => sum + one.height + gap, 0);
	for (const one of middle.toSorted((a, b) => a.y - b.y))
		sides[taken(sides.right) <= taken(sides.left) ? "right" : "left"].push(one);
	return (["left", "right"] as const).flatMap((side) =>
		spread(sides[side], height, gap).map(({ part, y }) => ({ part, side, y })),
	);
}

/** Moves them apart: down as far as each has to, then back up from the bottom. */
function spread(side: readonly Named[], height: number, gap: number): { readonly part: string; readonly y: number }[] {
	const placed = side.toSorted((a, b) => a.y - b.y).map((one) => ({ ...one }));
	let free = 0;
	for (const one of placed) {
		one.y = Math.max(one.y, free + one.height / 2);
		free = one.y + one.height / 2 + gap;
	}
	free = height;
	for (const one of placed.toReversed()) {
		one.y = Math.min(one.y, free - one.height / 2);
		free = one.y - one.height / 2 - gap;
	}
	return placed;
}
