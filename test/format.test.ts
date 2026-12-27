// Markdown as WhatsApp shows it, and long answers in parts.
import assert from "node:assert/strict";
import { it } from "node:test";
import { split, toWhatsApp } from "../whatsapp/format.ts";

it("turns Markdown's marks into WhatsApp's", () => {
	assert.equal(toWhatsApp("**bold**, *slanted*, ~~gone~~, ***both***"), "*bold*, _slanted_, ~gone~, *_both_*");
	assert.equal(toWhatsApp("## A **big** title"), "*A big title*");
	assert.equal(toWhatsApp("* one\n* two\n  + three"), "- one\n- two\n  - three");
	assert.equal(toWhatsApp("See [the docs](https://a.example/x_y) now"), "See the docs (https://a.example/x_y) now");
	assert.equal(toWhatsApp("[https://a.example](https://a.example)"), "https://a.example");
	assert.equal(toWhatsApp("one\n\n---\n\ntwo"), "one\n\ntwo");
});

it("leaves alone what only looks like a mark", () => {
	for (const text of ["2 * 3 * 4 = 24", "snake_case_name", "__init__", "a*b*c", "5 ** 2 ** 3", "- item", "> quote"])
		assert.equal(toWhatsApp(text), text);
	assert.equal(toWhatsApp("1\\. not a list \\*really\\*"), "1. not a list *really*");
});

it("keeps code as it is, without its language", () => {
	assert.equal(toWhatsApp("Run `a **b** c`"), "Run `a **b** c`");
	assert.equal(
		toWhatsApp("Look:\n```python\nx = 2 ** 3  # **no**\n\n\n\ny\n```\n**done**"),
		"Look:\n```\nx = 2 ** 3  # **no**\n\n\n\ny\n```\n*done*",
	);
	assert.equal(toWhatsApp("```\nnever closed"), "```\nnever closed\n```");
});

it("lines up a table in fixed-width letters", () => {
	assert.equal(
		toWhatsApp("| Name | Age |\n|---|--:|\n| **Ann** | 41 |\n| Bo | 7 |\n\nafter"),
		"```\nName  Age\nAnn   41\nBo    7\n```\n\nafter",
	);
});

it("cuts long text between paragraphs, lines or words, and loses nothing", () => {
	const words = Array.from({ length: 400 }, (_, n) => `word${n}`);
	const text = words.join(" ");
	const parts = split(text, 200);
	assert.ok(parts.every((part) => part.length <= 200));
	assert.deepEqual(parts.join(" ").split(" "), words);
	assert.deepEqual(split(`${"a".repeat(60)}\n\n${"b".repeat(60)}`, 100), ["a".repeat(60), "b".repeat(60)]);
	assert.deepEqual(split("short"), ["short"]);
	assert.deepEqual(split("  "), []);
});

it("cuts a word with no spaces, never through an emoji", () => {
	const text = "😀".repeat(300);
	const parts = split(text, 101);
	assert.equal(parts.join(""), text);
	assert.ok(parts.every((part) => part.isWellFormed()));
});

it("keeps a code block code in every part", () => {
	const code = Array.from({ length: 60 }, (_, n) => `line ${n}`);
	const parts = split(`\`\`\`\n${code.join("\n")}\n\`\`\``, 150);
	assert.ok(parts.length > 1);
	for (const part of parts) {
		assert.ok(part.length <= 150, `${part.length}`);
		assert.match(part, /^```\n[\s\S]*\n```$/);
	}
	assert.deepEqual(
		parts.flatMap((part) => part.split("\n").filter((line) => line !== "```")),
		code,
	);
});
