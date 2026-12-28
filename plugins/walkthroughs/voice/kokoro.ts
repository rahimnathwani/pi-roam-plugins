// The Kokoro speech model (Apache-2.0), run by ONNX Runtime on the CPU: phonemes in, sound out, with how long each
// phoneme lasts.
import { readFile } from "node:fs/promises";
import { availableParallelism } from "node:os";
import { join } from "node:path";
import ort from "onnxruntime-node";

/** Samples in one frame: the model says how long a phoneme lasts in frames. */
export const FRAME_SAMPLES = 600;
/** The most phonemes the model takes at once. */
export const PHONEMES_MAX = 510;
/** The numbers in a voice's style: it has one style for each count of phonemes. */
const STYLE_SIZE = 256;

/** The model's number for each phoneme and mark it knows. */
const IDS = new Map(
	Object.entries({
		...{
			";": 1,
			":": 2,
			",": 3,
			".": 4,
			"!": 5,
			"?": 6,
			"—": 9,
			"…": 10,
			" ": 16,
			A: 24,
			I: 25,
			O: 31,
			T: 36,
			W: 39,
		},
		...{ Y: 41, ᵊ: 42, a: 43, b: 44, d: 46, f: 48, h: 50, i: 51, j: 52, k: 53, l: 54, m: 55, n: 56, p: 58, s: 61 },
		...{ t: 62, u: 63, v: 64, w: 65, z: 68, ɑ: 69, ɐ: 70, æ: 72, ɔ: 76, ð: 81, ʤ: 82, ə: 83, ɛ: 86, ɜ: 87, ɡ: 92 },
		...{ ɪ: 102, ŋ: 112, θ: 119, ɹ: 123, ʃ: 131, ʧ: 133, ʊ: 135, ʌ: 138, ʒ: 147, ˈ: 156, ˌ: 157, ᵻ: 177 },
	}),
);

/** What the model made of some phonemes. */
export interface Utterance {
	readonly samples: Float32Array;
	/** How many frames each phoneme lasts, between those of the silence before and after. */
	readonly frames: readonly number[];
}

export class Kokoro {
	readonly #folder: string;
	readonly #session: ort.InferenceSession;
	readonly #voices = new Map<string, Float32Array>();

	private constructor(folder: string, session: ort.InferenceSession) {
		this.#folder = folder;
		this.#session = session;
	}

	static async load(folder: string): Promise<Kokoro> {
		// Beyond four threads the model gets no faster. Pi keeps a core for itself.
		const intraOpNumThreads = Math.max(1, Math.min(4, availableParallelism() - 1));
		return new Kokoro(folder, await ort.InferenceSession.create(join(folder, "model.onnx"), { intraOpNumThreads }));
	}

	/** Says `phonemes`, all of which the model knows, at most `PHONEMES_MAX` of them. */
	async say(phonemes: string, voice: string): Promise<Utterance> {
		const ids = [...phonemes].map((phoneme) => {
			const id = IDS.get(phoneme);
			if (id === undefined) throw new Error(`Kokoro has no phoneme ${JSON.stringify(phoneme)}`);
			return BigInt(id);
		});
		const styles = await this.#styles(voice);
		const style = styles.slice((ids.length - 1) * STYLE_SIZE, ids.length * STYLE_SIZE);
		const { waveform, durations } = await this.#session.run({
			input_ids: new ort.Tensor("int64", BigInt64Array.from([0n, ...ids, 0n]), [1, ids.length + 2]),
			style: new ort.Tensor("float32", style, [1, STYLE_SIZE]),
			speed: new ort.Tensor("float32", [1], [1]),
		});
		return {
			samples: waveform!.data as Float32Array,
			frames: Array.from(durations!.data as Float32Array, (frames) => Math.max(1, Math.round(frames))),
		};
	}

	async #styles(voice: string): Promise<Float32Array> {
		const known = this.#voices.get(voice);
		if (known !== undefined) return known;
		const bytes = await readFile(join(this.#folder, `${voice}.bin`));
		const styles = new Float32Array(new Uint8Array(bytes).buffer);
		this.#voices.set(voice, styles);
		return styles;
	}
}
