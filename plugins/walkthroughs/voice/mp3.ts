// Sound as MP3, which every browser plays: a minute of speech is about 360 kB.
import { createMp3Encoder } from "wasm-media-encoders";
import { SAMPLE_RATE } from "./protocol.ts";

const KILOBITS_PER_SECOND = 48;
const CHUNK_SAMPLES = SAMPLE_RATE;

export async function mp3Of(samples: Float32Array): Promise<Uint8Array> {
	const encoder = await createMp3Encoder();
	encoder.configure({ sampleRate: SAMPLE_RATE, channels: 1, bitrate: KILOBITS_PER_SECOND });
	const parts: Uint8Array[] = [];
	// The encoder answers with its own memory, which its next call writes over.
	for (let at = 0; at < samples.length; at += CHUNK_SAMPLES)
		parts.push(encoder.encode([samples.subarray(at, at + CHUNK_SAMPLES)]).slice());
	parts.push(encoder.finalize().slice());
	return Buffer.concat(parts);
}
