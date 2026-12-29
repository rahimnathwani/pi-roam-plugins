// Playing a walkthrough: one audio element for all its slides, whose sound comes over the page's link a slide ahead of
// the one that is shown. A press on Play means "play on": the next slide follows by itself, and a slide whose sound is
// still being made is waited for.
import { type Access, useAction } from "@earendil-works/pi-roam/v1/web";
import { type RefObject, useCallback, useEffect, useEffectEvent, useRef, useState } from "react";
import type { ClipId, Slide, SlideId, Speech, WalkthroughKind } from "./contract.ts";

/** The word that is being said: the last one that has begun. */
export interface Position {
	readonly paragraph: number;
	readonly word: number;
}

export interface Player {
	/** Whether the person wants it to play; it may be waiting for its sound. */
	readonly playing: boolean;
	/** Whether it has played all there is so far, and goes on when another slide comes. */
	readonly caughtUp: boolean;
	/** `undefined` before the first word. */
	readonly position: Position | undefined;
	/** Why the sound of the shown slide didn't come or doesn't play. */
	readonly error: string | undefined;
	toggle(): void;
	pause(): void;
	/** Plays from a second of the shown slide. */
	playFrom(second: number): void;
	readonly audio: AudioProps;
}

export interface AudioProps {
	readonly ref: RefObject<HTMLAudioElement | null>;
	onEnded(): void;
	onError(): void;
	onPause(): void;
	onPlay(): void;
	onTimeUpdate(): void;
}

export interface PlayerOptions {
	readonly read: Access<typeof WalkthroughKind.contract, "read"> | undefined;
	readonly slide: Slide | undefined;
	readonly first: Slide | undefined;
	readonly next: Slide | undefined;
	/** Whether no more slides follow the last one. */
	readonly finished: boolean;
	readonly speed: number;
	/** Whether it plays without a press at first, where the browser allows it. */
	readonly startsAlone: boolean;
	readonly go: (slide: SlideId) => void;
	/** Told how much of the shown slide has been played, 0 to 1, as it plays. */
	readonly onProgress: (played: number) => void;
	/** What to say of a sound that the browser can't play. */
	readonly unplayable: string;
}

export function usePlayer({
	read,
	slide,
	first,
	next,
	finished,
	speed,
	startsAlone,
	go,
	onProgress,
	unplayable,
}: PlayerOptions): Player {
	const element = useRef<HTMLAudioElement>(null);
	const { url, failure, getAgain } = useSound(read, slide, next);
	const [playing, setPlaying] = useState(startsAlone);
	// Which sound, so that the next slide never takes the end of the one before for its own.
	const [played, setPlayed] = useState<string>();
	const ended = url !== undefined && played === url;
	const [broken, setBroken] = useState<string>();
	const [position, setPosition] = useState<Position>();

	const play = useCallback(() => {
		setPlaying(true);
		setPlayed(undefined);
		// Also while there is no sound yet: a phone lets the element play later only if this press started it. Refused only
		// where no press allowed sound: then the person presses Play.
		element.current?.play().catch((error: unknown) => {
			if (error instanceof DOMException && error.name === "NotAllowedError") setPlaying(false);
		});
	}, []);
	const pause = useCallback(() => {
		setPlaying(false);
		element.current?.pause();
	}, []);

	const follow = useEffectEvent(() => {
		const audio = element.current;
		if (audio === null || slide?.speech.kind !== "ready") return;
		onProgress(url === undefined ? 0 : Math.min(1, audio.currentTime / slide.speech.seconds));
		const now =
			url === undefined || audio.currentTime === 0 ? undefined : positionAt(slide.speech, audio.currentTime);
		setPosition((before) => (same(before, now) ? before : now));
	});

	// Another slide, or another sound of this one: from its start.
	const start = useEffectEvent(() => {
		if (playing) play();
	});
	// biome-ignore lint/correctness/useExhaustiveDependencies: a slide without a sound stops the one before it too.
	useEffect(() => {
		const audio = element.current;
		if (audio === null) return;
		setPlayed(undefined);
		setPosition(undefined);
		onProgress(0);
		if (url === undefined) {
			audio.pause();
			audio.removeAttribute("src");
			// Without this it keeps the sound it had, and plays that.
			audio.load();
			return;
		}
		audio.src = url;
		start();
	}, [slide?.slide, url, onProgress]);

	useEffect(() => {
		const audio = element.current;
		if (audio === null) return;
		// The first is what another source starts with.
		audio.defaultPlaybackRate = speed;
		audio.playbackRate = speed;
	}, [speed]);

	useEffect(() => {
		if (!playing || url === undefined) return;
		let frame = requestAnimationFrame(function each() {
			follow();
			frame = requestAnimationFrame(each);
		});
		return () => cancelAnimationFrame(frame);
	}, [playing, url]);

	// At a slide's end: on to the next one, also when it is written only now.
	const over = ended && next === undefined && finished;
	const failed = slide?.speech.kind === "failed" || failure !== undefined;
	useEffect(() => {
		if (!playing) return;
		if (failed || over) setPlaying(false);
		else if (ended && next !== undefined) go(next.slide);
	}, [playing, ended, failed, next, over, go]);

	return {
		playing,
		caughtUp: playing && ended && next === undefined,
		position,
		error: failure ?? (broken !== undefined && broken === url ? unplayable : undefined),
		toggle: () => {
			if (playing) return pause();
			if (failure !== undefined) getAgain();
			if (over && first !== undefined && first !== slide) {
				setPlaying(true);
				go(first.slide);
			} else play();
		},
		pause,
		playFrom: (second) => {
			const audio = element.current;
			if (audio === null || url === undefined) return;
			audio.currentTime = second;
			play();
		},
		audio: {
			ref: element,
			onEnded: () => setPlayed(url),
			onError: () => {
				if (url === undefined) return;
				setBroken(url);
				setPlaying(false);
			},
			// By the keys of a headset, or a call that comes in.
			onPause: () => {
				const audio = element.current;
				// Told late, it may be playing the next slide by now.
				if (audio?.paused && !audio.ended && audio.hasAttribute("src")) setPlaying(false);
			},
			onPlay: () => setPlaying(true),
			onTimeUpdate: follow,
		},
	};
}

function same(a: Position | undefined, b: Position | undefined): boolean {
	return a?.paragraph === b?.paragraph && a?.word === b?.word;
}

function positionAt({ starts }: Extract<Speech, { kind: "ready" }>, second: number): Position | undefined {
	for (let paragraph = starts.length - 1; paragraph >= 0; paragraph--) {
		const word = starts[paragraph]!.findLastIndex((start) => start <= second);
		if (word >= 0) return { paragraph, word };
	}
	return undefined;
}

/** A promise of why a recording didn't come; `undefined` when it is there. */
type Load = Promise<string | undefined>;

const clipOf = (slide: Slide | undefined) => (slide?.speech.kind === "ready" ? slide.speech.clip : undefined);

/**
 * The sound of the slide `shown`, and of `next` ahead of its turn. Each is asked for once and kept while the player is
 * there; one that didn't come is asked for again when its slide is shown.
 */
function useSound(read: PlayerOptions["read"], shown: Slide | undefined, next: Slide | undefined) {
	const action = useAction(read);
	const [urls, setUrls] = useState<ReadonlyMap<ClipId, string>>(new Map());
	const [failure, setFailure] = useState<{ readonly clip: ClipId; readonly error: string }>();
	const [tries, setTries] = useState(0);
	const kept = useRef({ loads: new Map<ClipId, Load>(), urls: [] as string[] });

	const load = useEffectEvent((slide: SlideId, clip: ClipId): Load => {
		const own = kept.current;
		const get = async () => {
			if (read === undefined) return undefined;
			const result = await action.overlap((ctx) => read.clip({ slide }, ctx));
			if (own !== kept.current) return undefined;
			if (result.kind === "failed") {
				own.loads.delete(clip);
				return result.error;
			}
			const url = URL.createObjectURL(new Blob([new Uint8Array(result.value.mp3)], { type: "audio/mpeg" }));
			own.urls.push(url);
			setUrls((all) => new Map(all).set(clip, url));
			return undefined;
		};
		const loading = own.loads.get(clip) ?? get();
		own.loads.set(clip, loading);
		return loading;
	});

	const [shownSlide, shownClip] = [shown?.slide, clipOf(shown)];
	// biome-ignore lint/correctness/useExhaustiveDependencies: another try asks again.
	useEffect(() => {
		if (shownSlide === undefined || shownClip === undefined) return;
		let left = false;
		void load(shownSlide, shownClip).then((error) => {
			if (error !== undefined && !left) setFailure({ clip: shownClip, error });
		});
		return () => {
			left = true;
			setFailure(undefined);
		};
	}, [shownSlide, shownClip, tries]);
	const [nextSlide, nextClip] = [next?.slide, clipOf(next)];
	useEffect(() => {
		if (nextSlide !== undefined && nextClip !== undefined) void load(nextSlide, nextClip);
	}, [nextSlide, nextClip]);
	useEffect(
		() => () => {
			for (const url of kept.current.urls) URL.revokeObjectURL(url);
			kept.current = { loads: new Map(), urls: [] };
		},
		[],
	);
	return {
		url: shownClip === undefined ? undefined : urls.get(shownClip),
		/** Why the shown slide's didn't come. */
		failure: failure?.clip === shownClip ? failure?.error : undefined,
		getAgain: () => {
			setFailure(undefined);
			setTries((count) => count + 1);
		},
	};
}
