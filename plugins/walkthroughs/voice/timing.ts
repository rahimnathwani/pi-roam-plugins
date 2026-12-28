// When each word is said, from how long the model held each phoneme. As Kokoro's own pipeline counts it
// (`KPipeline.join_timestamps`, Apache-2.0): a word lasts from the middle of the space before it to the middle of the
// space after it.
import type { Sound } from "./english/english.ts";
import { FRAME_SAMPLES, PHONEMES_MAX } from "./kokoro.ts";
import { SAMPLE_RATE, wordsIn } from "./protocol.ts";

const FRAME_SECONDS = FRAME_SAMPLES / SAMPLE_RATE;
/** Frames of a sound's first silence in which its first word has begun already. */
const EARLY_FRAMES = 3;

/** The most punctuation after a word that the model reads: a longer row says no more. */
const MARKS_MAX = 8;

/** When a stretch of the text is said. */
export interface Timed {
	readonly start: number;
	readonly end: number;
	readonly from: number;
	readonly to: number;
}

/** What the model reads for `sounds`. */
export function phonemesOf(sounds: readonly Sound[]): string {
	return sounds
		.map(({ phonemes, after }) => phonemes + after)
		.join("")
		.trim();
}

/** What of `sounds` can be said, in runs the model takes at once: cut after a sentence, else at another pause, else between words. */
export function runsOf(sounds: readonly Sound[]): Sound[][] {
	const runs: Sound[][] = [];
	let rest = sounds.filter(({ phonemes }) => phonemes !== "").map(shortened);
	while (rest.length > 0) {
		let length = 0;
		let fits = 0;
		while (fits < rest.length) {
			const { phonemes, after } = rest[fits]!;
			length += phonemes.length + after.length;
			if (length > PHONEMES_MAX) break;
			fits++;
		}
		const cut = fits === rest.length ? fits : cutOf(rest.slice(0, fits));
		runs.push(rest.slice(0, cut));
		rest = rest.slice(cut);
	}
	return runs;
}

/** Where to cut `sounds`, after which more follow. */
function cutOf(sounds: readonly Sound[]): number {
	for (const pause of [/[.!?…]/, /[;:]/, /[,—]/]) {
		const at = sounds.findLastIndex(({ after }) => pause.test(after));
		if (at >= 0) return at + 1;
	}
	return sounds.length;
}

/** One stretch too long for the model by itself (a page-long address, a line of dots): what fits of it. */
function shortened(sound: Sound): Sound {
	const marks = sound.after.trimEnd();
	const after = marks.slice(0, MARKS_MAX) + sound.after.slice(marks.length, marks.length + 1);
	return { ...sound, phonemes: sound.phonemes.slice(0, PHONEMES_MAX - after.length), after };
}

/** When each of `sounds`, said in one run whose first moment is `offset`, begins and ends. `frames` are the model's. */
export function timed(sounds: readonly Sound[], frames: readonly number[], offset: number): Timed[] {
	// Position 0 is the silence before the first phoneme.
	let position = 1;
	let time = frames[0]!;
	let from = Math.max(0, time - EARLY_FRAMES);
	const pass = (count: number) => {
		for (const end = position + count; position < end; position++) time += frames[position] ?? 0;
		return time;
	};
	return sounds.map(({ start, end, phonemes, after }) => {
		const marks = after.trimEnd();
		const said = pass(phonemes.length);
		const paused = pass(marks.length);
		// The space belongs half to each of its neighbours.
		const middle = (paused + pass(after.length - marks.length)) / 2;
		const to = marks === "" ? middle : said;
		const result = { start, end, from: offset + from * FRAME_SECONDS, to: offset + to * FRAME_SECONDS };
		from = middle;
		return result;
	});
}

/** The second at which each word of `text`, said from `offset` on, begins, by `times`, the sounds it is made of. */
export function wordStarts(text: string, times: readonly Timed[], offset: number): number[] {
	let at = 0;
	let last = times[0]?.from ?? offset;
	return wordsIn(text).map((word) => {
		while (at < times.length && times[at]!.end <= word.start) last = times[at++]!.to;
		const time = times[at];
		// Nothing said, as for a dash: it is passed as the word before it ends.
		if (time === undefined || time.start >= word.end) return last;
		if (time.start >= word.start) return time.from;
		// One of several words said as one, as in "a == b": its share of the way.
		return time.from + ((time.to - time.from) * (word.start - time.start)) / (time.end - time.start);
	});
}
