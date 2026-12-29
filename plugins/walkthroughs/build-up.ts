// A diagram that appears as it is explained: a part that the voice will point at stays faint until the voice gets there,
// and an arrow until both its ends are there. Parts the voice never points at are there from the start.
import { type RefObject, useEffect, useMemo } from "react";
import type { Paragraph } from "./narration.ts";
import type { Position } from "./player.ts";
import { diagramPart } from "./pointer.tsx";
import { wordsIn } from "./voice/protocol.ts";

/** What marks a part whose turn comes later, and the one the voice is at (`walkthrough.module.css`). */
const LATER = "data-later";
const CURRENT = "data-current";

/** `playing` is whether the voice speaks or is about to: a slide that nobody plays is shown whole. */
export function useBuildUp(
	slide: RefObject<HTMLElement | null>,
	paragraphs: readonly Paragraph[],
	position: Position | undefined,
	playing: boolean,
): void {
	const cues = useMemo(
		() =>
			paragraphs.flatMap(({ cues }, paragraph) =>
				cues.flatMap(({ start, target }) =>
					target.kind === "words" ? [{ paragraph, start, slug: target.slug }] : [],
				),
			),
		[paragraphs],
	);
	const word = position && wordsIn(paragraphs[position.paragraph]?.text ?? "")[position.word];
	const begun =
		word === undefined
			? 0
			: cues.filter(
					({ paragraph, start }) =>
						paragraph < position!.paragraph || (paragraph === position!.paragraph && start < word.end),
				).length;
	const building = playing || position !== undefined;
	useEffect(() => {
		const root = slide.current;
		if (root === null || !building || cues.length === 0) return;
		const mark = () => {
			const there = new Set(cues.slice(0, begun).flatMap(({ slug }) => diagramPart(root, slug) ?? []));
			const current = begun === 0 ? undefined : diagramPart(root, cues[begun - 1]!.slug)?.dataset.id;
			const later = new Set(cues.slice(begun).flatMap(({ slug }) => diagramPart(root, slug) ?? []));
			for (const svg of root.querySelectorAll("svg.pele")) {
				const parts = [...svg.querySelectorAll<SVGElement>("[data-id]")];
				const idsOf = (some: ReadonlySet<Element>) =>
					new Set(parts.filter((part) => some.has(part)).map(({ dataset }) => dataset.id!));
				const now = idsOf(there);
				const hidden = laterParts(
					svg.querySelector(".pele-message") === null ? "parts" : "story",
					parts.map(({ dataset }) => dataset.id!),
					now,
					idsOf(later),
				);
				for (const part of parts) {
					const id = part.dataset.id!;
					part.toggleAttribute(LATER, hidden.has(id));
					part.toggleAttribute(CURRENT, id === current);
				}
			}
		};
		mark();
		// A diagram is drawn a moment after the text.
		const drawn = new MutationObserver(mark);
		drawn.observe(root, { childList: true, subtree: true });
		return () => {
			drawn.disconnect();
			for (const mark of [LATER, CURRENT])
				for (const part of root.querySelectorAll(`[${mark}]`)) part.removeAttribute(mark);
		};
	}, [slide, cues, begun, building]);
}

/** A message of a sequence diagram, by its number from the top. */
const MESSAGE = /^i(\d+)$/;

/**
 * Which of a diagram's `parts` come later, when the voice has been at `there` and will be at `later`. A `story`, a
 * sequence diagram, is told from the top, so its messages come in order, those between two that the voice names too, and
 * who takes part is there from the start.
 */
export function laterParts(
	kind: "parts" | "story",
	parts: readonly string[],
	there: ReadonlySet<string>,
	later: ReadonlySet<string>,
): ReadonlySet<string> {
	const waiting = later.difference(there);
	if (kind === "parts") return new Set(parts.filter((id) => waiting.has(id) || endsOf(id, waiting)));
	const numberOf = (id: string) => Number(MESSAGE.exec(id)?.[1] ?? -1);
	if (![...waiting].some((id) => numberOf(id) >= 0)) return new Set();
	const reached = Math.max(-1, ...[...there].map(numberOf));
	return new Set(parts.filter((id) => numberOf(id) > reached));
}

/** Whether the arrow `id` (`L_<from>_<to>_<number>` in a flowchart) starts or ends at one of `parts`. */
function endsOf(id: string, parts: ReadonlySet<string>): boolean {
	const ends = /^L_(.+)_\d+$/.exec(id)?.[1];
	return ends !== undefined && [...parts].some((part) => ends.startsWith(`${part}_`) || ends.endsWith(`_${part}`));
}
