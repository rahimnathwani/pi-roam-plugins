// What Pi's server and the voice's own process (`program.ts`) say to each other. Types and pure functions only: the
// page uses them too.

/** Samples per second of the voice's sound. */
export const SAMPLE_RATE = 24_000;

/** A paragraph of narration as it is shown, and which stretches of it are code. */
export interface SpokenText {
	readonly text: string;
	readonly code: readonly { readonly start: number; readonly end: number }[];
}

/** Paragraphs to say in one go, as one sound. */
export interface SpeakRequest {
	readonly id: number;
	/** The model's folder: `model.onnx` and `<voice>.bin`. */
	readonly folder: string;
	readonly voice: string;
	readonly paragraphs: readonly SpokenText[];
}

/** The sound of a slide's narration, and when each of its words begins. */
export interface Speech {
	readonly mp3: Uint8Array;
	readonly seconds: number;
	/** For each paragraph, the second at which each of its words (`wordsIn`) begins. */
	readonly starts: readonly (readonly number[])[];
}

export type SpeakReply =
	| { readonly id: number; readonly kind: "spoken"; readonly speech: Speech }
	| { readonly id: number; readonly kind: "failed"; readonly error: string };

/** The words of a paragraph as the page highlights them: what stands between spaces. */
export function wordsIn(text: string): { readonly start: number; readonly end: number }[] {
	return [...text.matchAll(/\S+/g)].map(({ 0: word, index }) => ({ start: index, end: index + word.length }));
}
