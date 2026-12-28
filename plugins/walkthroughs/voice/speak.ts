// A slide's narration to sound: its paragraphs one after the other. The silence the model leaves around what it says is
// the breath between them.
import { soundsOf } from "./english/english.ts";
import type { Kokoro } from "./kokoro.ts";
import { leveled } from "./loudness.ts";
import { mp3Of } from "./mp3.ts";
import { SAMPLE_RATE, type Speech, type SpokenText } from "./protocol.ts";
import { phonemesOf, runsOf, type Timed, timed, wordStarts } from "./timing.ts";

/** Chrome plays an MP3's sound this much later than it was encoded, Safari half as much. */
const DECODER_DELAY_SECONDS = 1105 / SAMPLE_RATE;

export async function speak(kokoro: Kokoro, voice: string, paragraphs: readonly SpokenText[]): Promise<Speech> {
	const parts: Float32Array[] = [];
	let samples = 0;
	const starts: number[][] = [];
	for (const { text, code } of paragraphs) {
		const times: Timed[] = [];
		const now = () => samples / SAMPLE_RATE + DECODER_DELAY_SECONDS;
		const from = now();
		for (const run of runsOf(soundsOf(text, code))) {
			const utterance = await kokoro.say(phonemesOf(run), voice);
			times.push(...timed(run, utterance.frames, now()));
			parts.push(utterance.samples);
			samples += utterance.samples.length;
		}
		starts.push(wordStarts(text, times, from).map((second) => Math.round(second * 100) / 100));
	}
	if (samples === 0) throw new Error("there is nothing in it that the voice can say");
	const whole = new Float32Array(samples);
	let at = 0;
	for (const part of parts) {
		whole.set(part, at);
		at += part.length;
	}
	return { mp3: await mp3Of(leveled(whole)), seconds: samples / SAMPLE_RATE, starts };
}
