// The bar under a slide: how far the walkthrough is, a slide per piece, and the buttons.
import { Button, IconButton, Text } from "@earendil-works/elanor-react";
import {
	type Access,
	CheckIcon,
	ChevronLeftIcon,
	ChevronRightIcon,
	Menu,
	useAction,
	useMessages,
	usePopup,
} from "@earendil-works/pi-roam/v1/web";
import type { ReactNode, Ref } from "react";
import { type Slide, type SlideId, VOICES, type Voice, type WalkthroughKind } from "./contract.ts";
import { PauseIcon, PlayIcon } from "./icons.tsx";
import { messages } from "./messages.ts";
import { SPEEDS } from "./speed.ts";
import styles from "./walkthrough.module.css";

export interface ControlsProps {
	readonly slides: readonly Slide[];
	readonly at: number;
	readonly playing: boolean;
	readonly speed: number;
	readonly voice: Voice;
	/** The one who may write it picks its voice. */
	readonly write: Access<typeof WalkthroughKind.contract, "write"> | undefined;
	/** The pieces, whose `--now` says how much of the shown slide has been played. */
	readonly pieces: Ref<HTMLOListElement>;
	readonly onToggle: () => void;
	readonly onGo: (slide: SlideId) => void;
	readonly onSpeed: (speed: number) => void;
	readonly children: ReactNode;
}

export function Controls(props: ControlsProps) {
	const { slides, at, playing, pieces, onToggle, onGo, children } = props;
	const { t } = useMessages(messages);
	const go = (index: number) => () => {
		const slide = slides[index];
		if (slide !== undefined) onGo(slide.slide);
	};
	return (
		<div className={styles.controls}>
			<ol aria-label={t("slides")} className={styles.pieces} ref={pieces}>
				{slides.map(({ slide, title, speech }, index) => (
					<li
						data-state={index < at ? "played" : index === at ? "current" : undefined}
						key={slide}
						style={{ flexGrow: speech.kind === "ready" ? speech.seconds : TYPICAL_SECONDS }}
					>
						<button
							aria-current={index === at ? "step" : undefined}
							aria-label={t("goTo", index + 1, title)}
							onClick={go(index)}
							title={title}
							type="button"
						/>
					</li>
				))}
			</ol>
			<div className={styles.bar}>
				<IconButton aria-label={t("previous")} density="default" disabled={at === 0} onClick={go(at - 1)}>
					<ChevronLeftIcon />
				</IconButton>
				<IconButton
					aria-label={t(playing ? "pause" : "play")}
					density="default"
					disabled={slides.length === 0}
					hierarchy="primary"
					onClick={onToggle}
				>
					{playing ? <PauseIcon /> : <PlayIcon />}
				</IconButton>
				<IconButton
					aria-label={t("next")}
					density="default"
					disabled={at >= slides.length - 1}
					onClick={go(at + 1)}
				>
					<ChevronRightIcon />
				</IconButton>
				{slides.length === 0 ? null : <Text className={styles.count}>{t("slideOf", at + 1, slides.length)}</Text>}
				<span className={styles.spacer} />
				<SoundMenu {...props} />
				{children}
			</div>
		</div>
	);
}

/** How wide the piece of a slide is whose sound isn't there yet. */
const TYPICAL_SECONDS = 12;

function SoundMenu({ speed, voice, write, onSpeed }: ControlsProps) {
	const { t } = useMessages(messages);
	const popup = usePopup();
	const action = useAction(write);
	const check = (picked: boolean) => ({
		"aria-current": picked ? ("true" as const) : undefined,
		endAdornment: picked ? <CheckIcon /> : undefined,
	});
	return (
		<Menu.Root popup={popup}>
			<Menu.Trigger
				render={
					<Button
						aria-label={t("speedAndVoice", speed)}
						className={styles.speed}
						density="compact"
						hierarchy="tertiary"
					>
						{t("times", speed)}
					</Button>
				}
			/>
			<Menu.Portal>
				<Menu.Positioner align="end" side="top" sideOffset={4}>
					<Menu.Popup>
						<Menu.Group>
							<Menu.GroupLabel>{t("speed")}</Menu.GroupLabel>
							{SPEEDS.map((one) => (
								<Menu.Item key={one} onClick={() => onSpeed(one)} {...check(one === speed)}>
									{t("times", one)}
								</Menu.Item>
							))}
						</Menu.Group>
						{write === undefined ? null : (
							<Menu.Group>
								<Menu.GroupLabel>{t("voice")}</Menu.GroupLabel>
								{VOICES.map((one) => (
									<Menu.Item
										key={one}
										onClick={() => action.run((ctx) => write.setVoice({ voice: one }, ctx))}
										{...check(one === voice)}
									>
										{t("voiceName", one)}
									</Menu.Item>
								))}
							</Menu.Group>
						)}
					</Menu.Popup>
				</Menu.Positioner>
			</Menu.Portal>
		</Menu.Root>
	);
}
