// Every voice is as loud as the others, and nothing is cut off.
import assert from "node:assert/strict";
import { it } from "node:test";
import { leveled } from "../voice/loudness.ts";

const tone = (loudness: number) => Float32Array.from({ length: 24_000 }, (_, at) => loudness * Math.sin(at / 20));
const peak = (samples: Float32Array) => samples.reduce((most, sample) => Math.max(most, Math.abs(sample)), 0);

it("brings a quiet voice and a loud one to the same level", () => {
	assert.ok(Math.abs(peak(leveled(tone(0.1))) - peak(leveled(tone(0.5)))) < 0.01);
});

it("presses a sudden loud sound instead of cutting it", () => {
	const samples = tone(0.1);
	samples[100] = 1;
	const after = leveled(samples);
	assert.ok(after[100]! > 0.85 && after[100]! <= 0.9);
});

it("leaves silence silent", () => {
	assert.equal(peak(leveled(new Float32Array(1_000))), 0);
});
