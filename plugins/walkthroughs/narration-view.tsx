// What the voice says, to read along: the word it is at is marked, and a click on a word plays from there.
import { type MouseEvent, memo, type ReactNode, useEffect, useRef } from "react";
import type { Paragraph } from "./narration.ts";
import type { Position } from "./player.ts";
import { wordsIn } from "./voice/protocol.ts";
import styles from "./walkthrough.module.css";

interface NarrationProps {
	readonly paragraphs: readonly Paragraph[];
	readonly position: Position | undefined;
	/** Nothing to play from while there is no sound. */
	readonly onWord: ((position: Position) => void) | undefined;
}

export function Narration({ paragraphs, position, onWord }: NarrationProps) {
	const root = useRef<HTMLDivElement>(null);
	// biome-ignore lint/correctness/useExhaustiveDependencies: another word is where the text scrolls to.
	useEffect(() => {
		root.current?.querySelector("[data-word][data-now]")?.scrollIntoView({ block: "nearest" });
	}, [position]);
	const click = ({ target }: MouseEvent) => {
		const word = (target as Element).closest<HTMLElement>("[data-word]");
		const paragraph = word?.closest<HTMLElement>("[data-paragraph]");
		// A click that ends a selection is for copying.
		if (!word || !paragraph || getSelection()?.isCollapsed === false) return;
		onWord?.({ paragraph: Number(paragraph.dataset.paragraph), word: Number(word.dataset.word) });
	};
	return (
		// biome-ignore lint/a11y/noStaticElementInteractions: for a pointer; the keys move by slides.
		// biome-ignore lint/a11y/useKeyWithClickEvents: as above.
		<div
			className={styles.narration}
			data-playable={onWord === undefined ? undefined : ""}
			data-selectable=""
			onClick={click}
			ref={root}
		>
			{paragraphs.map((paragraph, index) => (
				<Said
					// biome-ignore lint/suspicious/noArrayIndexKey: paragraphs are known by their place.
					key={index}
					index={index}
					now={position?.paragraph === index ? position.word : undefined}
					paragraph={paragraph}
				/>
			))}
		</div>
	);
}

/** One paragraph; only the one that is being said is drawn again as the voice goes on. */
const Said = memo(function Said({
	paragraph: { text, code },
	index,
	now,
}: {
	readonly paragraph: Paragraph;
	readonly index: number;
	readonly now: number | undefined;
}) {
	const parts: ReactNode[] = [];
	wordsIn(text).forEach(({ start, end }, word) => {
		if (word > 0) parts.push(" ");
		const isCode = code.some((stretch) => stretch.start < end && stretch.end > start);
		parts.push(
			<span
				data-code={isCode ? "" : undefined}
				data-now={word === now ? "" : undefined}
				data-word={word}
				key={start}
			>
				{text.slice(start, end)}
			</span>,
		);
	});
	return (
		<p data-now={now === undefined ? undefined : ""} data-paragraph={index}>
			{parts}
		</p>
	);
});
