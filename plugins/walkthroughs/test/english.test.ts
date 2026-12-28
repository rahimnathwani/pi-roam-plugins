// How written English and code are said. What is right was heard: these are the readings that a voice got wrong before.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { codeReading } from "../voice/english/code.ts";
import { soundsOf } from "../voice/english/english.ts";
import { saidIn } from "../voice/english/prose.ts";

const phonemes = (text: string) =>
	soundsOf(text, [])
		.map((sound) => sound.phonemes + sound.after)
		.join("");

describe("code", () => {
	for (const [code, reading] of [
		["useEffect", "use effect"],
		["HF_HUB_OFFLINE", "HF HUB offline"],
		["getUserById", "get user by id"],
		["HTTPServer", "HTTP server"],
		["render()", "render"],
		["len(items)", "len of items"],
		["x => x", "x arrow x"],
		["p && q || r", "p and q or r"],
		["i <= n", "i less than or equal to n"],
		["count += 1", "count plus equals 1"],
		["x ** 2", "x to the power of 2"],
		["std::io", "std colon colon io"],
		["Vec<String>", "Vec of string"],
		["str | None", "str or none"],
		["config.py", "config dot pie"],
		["__init__.py", "dunder init dot pie"],
		["src/app/main.go", "src slash app slash main dot go"],
		["~/.zshrc", "tilde slash dot zshrc"],
		["--port", "dash dash port"],
		["-rf", "dash R F"],
		["0x1F", "hex 1 F"],
		["v2.3.1", "version 2 point 3 point 1"],
	] as const)
		it(`${code} is "${reading}"`, () => assert.equal(codeReading(code), reading));
});

describe("prose", () => {
	for (const [text, reading] of [
		["5ms, 1.5s and 200MB", "5 milliseconds 1.5 seconds and 200 megabytes"],
		["1 ms at 60fps", "1 millisecond at 60 F P S"],
		["3x faster", "3 times faster"],
		["on Python 3.13", "on Python 3 point 13"],
		["sorting is O(n log n)", "sorting is order N log N"],
		["see issue #123", "see issue number 123"],
		["at https://docs.example.com/guide", "at docs dot example dot com slash guide"],
		["run it with --verbose", "run it with dash dash verbose"],
		["returns -1 after -5 ms", "returns minus 1 after minus 5 milliseconds"],
		["<5, >=10% or !=3", "less than 5 greater than or equal to 10% or not equals 3"],
		["10⁶, 10^6 and n²", "10 to the sixth 10 to the sixth and N squared"],
		["5×10⁻³ and 2^n", "5 times 10 to the minus 3 and 2 to the N"],
		["1-5 ms", "1 to 5 milliseconds"],
	] as const)
		it(`${text} is "${reading}"`, () =>
			assert.equal(
				saidIn(text, [])
					.map((said) => said.reading)
					.join(" "),
				reading,
			));

	it("says the same letters by their place in the sentence", () => {
		assert.equal(phonemes("The record we record is live."), "ðə ɹˈɛkəɹd wi ɹəkˈɔɹd ɪz lˈIv.");
		assert.equal(phonemes("We used to use it."), "wˌi jˈust tə jˈuz ɪt.");
	});

	it("says small words by the sound that follows, not the letter", () => {
		assert.equal(phonemes("I read an API and the array."), "ˌI ɹˈid ɐn ˌApˌiˈI ænd ði əɹˈA.");
	});

	it("leaves no word unsaid, known or not", () => {
		for (const text of [
			"Zustand, fzf, kubectl, nginx and Qwerkly frobnicators agree with Rahim.",
			"The `Vec<String>`, `**kwargs`, `a !== b` and `x?.y ?? z`.".replaceAll("`", ""),
			"It costs $3.50, or 12% of 1,234,567, since 2026.",
		])
			for (const { start, end, phonemes } of soundsOf(text, []))
				assert.match(phonemes, /[ˈˌɐəɪiʊuɛæɑɔʌAIOWYQ]/, text.slice(start, end));
	});

	it("says Greek letters by their names, and either micro sign", () => {
		assert.equal(phonemes("θ and Δt"), phonemes("theta and delta T"));
		assert.equal(phonemes("5\u00b5s"), phonemes("5\u03bcs"));
	});

	it("takes no time over text that is no English", () => {
		const start = performance.now();
		for (const text of ["A".repeat(2_000), "ae".repeat(1_000), "a.".repeat(1_000), `O(${"(".repeat(1_900)}`])
			for (const code of [[], [{ start: 0, end: text.length }]]) soundsOf(text, code);
		assert.ok(performance.now() - start < 2_000);
	});

	it("covers the text in order, so that each word shown has its moment", () => {
		const text = "Call useEffect, then src/app/main.go in 5 ms — or 1,000 times.";
		let last = 0;
		for (const { start, end } of soundsOf(text, [])) {
			assert.ok(start >= last && end > start);
			assert.doesNotMatch(text.slice(last, start), /[\p{L}\p{N}]/u);
			last = end;
		}
		assert.equal(text.slice(last), ".");
	});
});
