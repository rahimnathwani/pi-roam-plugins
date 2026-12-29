// The player: the slide, what is said about it, and the controls. It follows the walkthrough while an agent writes it.
import { Button, Text } from "@earendil-works/elanor-react";
import {
	type Access,
	ErrorLine,
	type ThingViewProps,
	useAction,
	useCommand,
	useMessages,
	usePageSlot,
} from "@earendil-works/pi-roam/v1/web";
import { type KeyboardEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Ask } from "./ask.tsx";
import { useBuildUp } from "./build-up.ts";
import { NextCommand, PlayCommand, PreviousCommand } from "./commands.ts";
import type { NarratorStatus, Slide, SlideId, WalkthroughId, WalkthroughKind } from "./contract.ts";
import { Controls } from "./controls.tsx";
import { madeJustNow } from "./made.ts";
import { messages } from "./messages.ts";
import { type Paragraph, paragraphsOf, type Target } from "./narration.ts";
import { Narration } from "./narration-view.tsx";
import { type Position, usePlayer } from "./player.ts";
import { Pointer } from "./pointer.tsx";
import type { ShownSlide } from "./route.ts";
import { SlideParts } from "./slide-view.tsx";
import { Speed } from "./speed.ts";
import { wordsIn } from "./voice/protocol.ts";
import styles from "./walkthrough.module.css";

export const PLAYER_READ = ["slides", "voice", "finished", "narrator"] as const;

export function WalkthroughScreen({
	thing,
	held,
	route,
}: ThingViewProps<typeof WalkthroughKind, typeof PLAYER_READ, ShownSlide>) {
	const { t } = useMessages(messages);
	const { slides, voice, finished, narrator } = held.data;
	const { rows } = slides;
	const found = rows.findIndex(({ slide }) => slide === route.value);
	const [place, setPlace] = useState(0);
	if (found >= 0 && found !== place) setPlace(found);
	// In place of a slide that was removed while it was shown: the one that stands there now.
	const at = found >= 0 ? found : Math.max(0, Math.min(place, rows.length - 1));
	const slide = rows[at];
	const next = rows[at + 1];
	const { read, write } = held.can;

	const [speed, setSpeed] = usePageSlot(Speed, "all");
	const pieces = useRef<HTMLOListElement>(null);
	const frame = useRef<HTMLElement>(null);
	const onProgress = useCallback((played: number) => pieces.current?.style.setProperty("--now", String(played)), []);
	// Slides are no pages of their own: Back leaves the walkthrough.
	const { replace } = route;
	const go = useCallback((to: SlideId) => replace(to), [replace]);
	const removed = route.value !== undefined && found < 0;
	const instead = removed ? slide?.slide : undefined;
	useEffect(() => {
		if (instead !== undefined) go(instead);
	}, [instead, go]);
	const [startsAlone] = useState(() => isAwaited(thing));
	const player = usePlayer({
		read,
		slide,
		first: rows[0],
		next,
		finished,
		speed,
		startsAlone,
		go,
		onProgress,
		unplayable: t("soundFailed"),
	});
	const { playing, position } = player;

	const paragraphs = useMemo(() => paragraphsOf(slide?.narration ?? ""), [slide?.narration]);
	const target = targetAt(paragraphs, position);
	useBuildUp(frame, paragraphs, position, playing);

	useCommand(PlayCommand, slide === undefined ? undefined : player.toggle);
	useCommand(NextCommand, next === undefined ? undefined : () => go(next.slide));
	useCommand(PreviousCommand, at === 0 ? undefined : () => go(rows[at - 1]!.slide));

	const speech = slide?.speech;
	const onWord =
		speech?.kind === "ready"
			? ({ paragraph, word }: Position) => player.playFrom(speech.starts[paragraph]?.[word] ?? 0)
			: undefined;
	return (
		// biome-ignore lint/a11y/noStaticElementInteractions: its buttons are what has the focus.
		<div className={styles.player} data-walkthrough={slide?.slide ?? ""} onKeyDown={pressFocused}>
			<div className={styles.stage} ref={measured}>
				{slide === undefined ? (
					<Text className={styles.empty}>{t("empty")}</Text>
				) : (
					<article
						className={styles.slide}
						data-body={slide.body.trim() === "" ? undefined : ""}
						data-code={slide.code === null ? undefined : ""}
						data-selectable=""
						key={slide.slide}
						ref={frame}
					>
						<SlideParts slide={slide} />
						<Pointer slide={frame} target={target} />
					</article>
				)}
			</div>
			<div className={styles.foot}>
				{slide === undefined ? null : <Narration onWord={onWord} paragraphs={paragraphs} position={position} />}
				<Notices error={player.error} caughtUp={player.caughtUp} narrator={narrator} slide={slide} write={write} />
				<Controls
					at={at}
					pieces={pieces}
					onGo={go}
					onSpeed={setSpeed}
					onToggle={player.toggle}
					playing={playing}
					slides={rows}
					speed={speed}
					voice={voice}
					write={write}
				>
					{read === undefined || slide === undefined ? null : (
						<Ask onOpen={player.pause} paragraph={position?.paragraph ?? 0} read={read} slide={slide.slide} />
					)}
				</Controls>
			</div>
			<audio {...player.audio} preload="auto" />
		</div>
	);
}

/** Tells the styles how high the stage is, which decides how large a diagram may be. */
function measured(stage: HTMLElement | null): (() => void) | undefined {
	if (stage === null) return undefined;
	const resized = new ResizeObserver(() => stage.style.setProperty("--stage-height", `${stage.clientHeight}px`));
	resized.observe(stage);
	return () => resized.disconnect();
}

/** Whether `thing` was made just now, for someone who has used this page: they asked for it and want to hear it. */
function isAwaited(thing: WalkthroughId): boolean {
	const used = navigator.userActivation?.hasBeenActive ?? false;
	return used && document.visibilityState === "visible" && madeJustNow(thing);
}

/** Space presses the button that has the focus; `PlayCommand` has it everywhere else in the player. */
function pressFocused(event: KeyboardEvent): void {
	const { key, repeat, target } = event;
	if (key !== " " || event.defaultPrevented || !(target instanceof HTMLButtonElement)) return;
	event.preventDefault();
	if (!repeat) target.click();
}

/** What the words being said point at: the last link that has begun in their paragraph. */
function targetAt(paragraphs: readonly Paragraph[], position: Position | undefined): Target | undefined {
	const paragraph = position && paragraphs[position.paragraph];
	const word = paragraph && wordsIn(paragraph.text)[position!.word];
	return word && paragraph.cues.findLast(({ start }) => start < word.end)?.target;
}

/** What keeps the voice from speaking, or the walkthrough from going on. */
function Notices({
	slide,
	narrator,
	error,
	caughtUp,
	write,
}: {
	readonly slide: Slide | undefined;
	readonly narrator: NarratorStatus;
	readonly error: string | undefined;
	readonly caughtUp: boolean;
	readonly write: Access<typeof WalkthroughKind.contract, "write"> | undefined;
}) {
	const { t } = useMessages(messages);
	const action = useAction(write);
	if (slide === undefined) return null;
	const failure =
		slide.speech.kind === "failed"
			? t("speechFailed")
			: slide.speech.kind === "waiting" && narrator.kind === "failed"
				? t("voiceFailed")
				: undefined;
	if (failure !== undefined)
		return (
			<div className={styles.notice}>
				<ErrorLine text={failure} />
				{write === undefined ? null : (
					<Button
						data-speak-again=""
						density="compact"
						hierarchy="tertiary"
						onClick={() => action.run((ctx) => write.speakFailed(ctx))}
						pending={action.pending}
					>
						{t("retry")}
					</Button>
				)}
			</div>
		);
	if (error !== undefined)
		return (
			<div className={styles.notice}>
				<ErrorLine text={error} />
			</div>
		);
	const words =
		slide.speech.kind === "waiting"
			? narrator.kind === "loading"
				? t("voiceLoading")
				: t("speechWaiting")
			: caughtUp
				? t("more")
				: undefined;
	return words === undefined ? null : (
		<Text className={styles.notice} role="status">
			{words}
			{slide.speech.kind === "waiting" && narrator.kind === "loading" ? (
				// Read out, it would interrupt a hundred times.
				<span aria-hidden="true"> {t("percent", Math.floor((100 * narrator.loaded) / narrator.total))}</span>
			) : null}
		</Text>
	);
}
