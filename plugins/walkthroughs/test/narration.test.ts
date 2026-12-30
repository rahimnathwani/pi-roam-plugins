// What the marks in a narration mean, and what they point at.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { findWords, paragraphsOf } from "../narration.ts";
import type { Sound } from "../voice/english/english.ts";
import { PHONEMES_MAX } from "../voice/kokoro.ts";
import { wordsIn } from "../voice/protocol.ts";
import { phonemesOf, runsOf, timed, wordStarts } from "../voice/timing.ts";

describe("narration", () => {
	it("is read without its marks, which keep their place", () => {
		const [first, second] = paragraphsOf(
			"First [`claim` reads\nit](#L12-L14), **always**.\n\n\nThen [the queue](#job-queue).",
		);
		assert.deepEqual(first, {
			text: "First claim reads it, always.",
			code: [{ start: 6, end: 11 }],
			cues: [{ start: 6, end: 20, href: "#L12-L14", target: { kind: "lines", first: 12, last: 14 } }],
		});
		assert.deepEqual(second!.cues[0]!.target, { kind: "words", slug: "job-queue" });
	});

	it("keeps what only looks like a mark", () => {
		const text = "a[0] and f(x), 2 ** 3, a lone ` and [a link](https://example.com)";
		assert.equal(paragraphsOf(text)[0]!.text, text);
	});

	it("finds whole words, whatever stands between them", () => {
		assert.deepEqual(findWords("a jobs, the **Job** queue", "job-queue"), { start: 14, end: 25 });
		assert.equal(findWords("the jobs queue", "job-queue"), undefined);
		assert.equal(findWords("running", "run"), undefined);
		assert.deepEqual(findWords("in the person's page", "the-persons-page"), { start: 3, end: 20 });
		assert.deepEqual(findWords("die Größe", "größe"), { start: 4, end: 9 });
	});
});

describe("times", () => {
	const sound = (start: number, end: number, phonemes: string, after = " "): Sound => ({
		start,
		end,
		phonemes,
		after,
	});

	it("gives each word shown its moment, also where several are said as one", () => {
		const text = "if a == b — go";
		const sounds = [sound(0, 2, "ɪf"), sound(3, 9, "ɐbː"), sound(12, 14, "ɡˈO", ".")];
		const frames = [10, ...Array(phonemesOf(sounds).length).fill(4), 10];
		const starts = wordStarts(text, timed(sounds, frames, 1), 1);
		assert.equal(starts.length, wordsIn(text).length);
		for (let at = 1; at < starts.length; at++) assert.ok(starts[at]! >= starts[at - 1]!, `word ${at}`);
		assert.ok(starts[0]! >= 1);
		assert.ok(starts[3]! < starts[5]!);
	});

	it("gives a paragraph of which nothing is said the moment it stands at", () => {
		assert.deepEqual(wordStarts("— …", [], 2.5), [2.5, 2.5]);
	});

	it("passes over what can't be said, and shortens a row of marks", () => {
		assert.deepEqual(runsOf([sound(0, 2, "")]), []);
		const [run] = runsOf([sound(0, 4, "wˈAt", `${"!".repeat(600)} `), sound(605, 608, ""), sound(609, 612, "nˈW")]);
		assert.equal(phonemesOf(run!), "wˈAt!!!!!!!! nˈW");
	});

	it("cuts a long paragraph after a sentence, and loses nothing", () => {
		const sentence = [...Array(20).keys()].map((at) => sound(at, at + 1, "əbˈaʊt", at === 19 ? ". " : " "));
		const sounds = Array(8).fill(sentence).flat();
		const runs = runsOf(sounds);
		assert.ok(runs.length > 1);
		assert.deepEqual(runs.flat(), sounds);
		for (const run of runs) {
			assert.ok(phonemesOf(run).length <= PHONEMES_MAX);
			assert.equal(run.at(-1)!.after, ". ");
		}
	});
});
