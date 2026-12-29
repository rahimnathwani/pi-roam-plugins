// Which parts of a diagram still wait for the voice, by their ids as Pele, which draws them, writes them.

/** An arrow of a flowchart: `L_<from>_<to>_<number>`. */
const ARROW = /^L_(.+)_\d+$/;

/** A message of a sequence diagram, by its number from the top. */
const MESSAGE = /^i(\d+)$/;

/**
 * Which of a diagram's `parts` come later, when the voice has been at `there` and will be at `later`. An arrow comes
 * with the last of its ends, and brings both when the voice names it. A `story`, a sequence diagram, is told from the
 * top: its messages come in order, those between two that the voice names too, and who takes part is there from the
 * start.
 */
export function laterParts(
	kind: "parts" | "story",
	parts: readonly string[],
	there: ReadonlySet<string>,
	later: ReadonlySet<string>,
): ReadonlySet<string> {
	if (kind === "story") {
		const numberOf = (id: string) => Number(MESSAGE.exec(id)?.[1] ?? -1);
		if (![...later].some((id) => !there.has(id) && numberOf(id) >= 0)) return new Set();
		const reached = Math.max(-1, ...[...there].map(numberOf));
		return new Set(parts.filter((id) => numberOf(id) > reached));
	}
	const shown = new Set(parts.filter((id) => there.has(id) || [...there].some((arrow) => isEnd(id, arrow))));
	const waiting = later.difference(shown);
	const isLater = (id: string) => waiting.has(id) || [...waiting].some((part) => isEnd(part, id));
	return new Set(parts.filter((id) => !shown.has(id) && isLater(id)));
}

/** Whether the arrow `arrow` starts or ends at `part`. */
function isEnd(part: string, arrow: string): boolean {
	const ends = ARROW.exec(arrow)?.[1];
	return ends !== undefined && (ends.startsWith(`${part}_`) || ends.endsWith(`_${part}`));
}
