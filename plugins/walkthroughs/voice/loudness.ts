// How loud the voice is. Kokoro's voices differ by some 5 dB, and all of them are quieter than other sound on a page.

/** The mean level of speech: with these voices about -16 LUFS, as podcasts have it. */
const SPEECH_LEVEL = 0.21;
/** Below this it is a pause. */
const SILENCE = 0.01;
const GAIN_MAX = 4;
/** From here to `CEILING` a louder sound is pressed together, not cut off. */
const KNEE = 0.6;
const CEILING = 0.9;

export function leveled(samples: Float32Array): Float32Array {
	const said = samples.filter((sample) => Math.abs(sample) > SILENCE);
	const mean = Math.sqrt(said.reduce((sum, sample) => sum + sample * sample, 0) / Math.max(1, said.length));
	const gain = Math.min(GAIN_MAX, SPEECH_LEVEL / Math.max(mean, SILENCE));
	return samples.map((sample) => pressed(sample * gain));
}

function pressed(sample: number): number {
	const level = Math.abs(sample);
	if (level <= KNEE) return sample;
	const room = CEILING - KNEE;
	return Math.sign(sample) * (KNEE + room * Math.tanh((level - KNEE) / room));
}
