// Drawings: how one is read and what is left out of it, what the voice can point at, and where its labels stand; and one
// on a slide, in a real browser (`npm run test:page`).
import assert from "node:assert/strict";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import {
	BROWSER_SKIP,
	DESKTOP,
	openPage,
	owner,
	PHONE,
	TEST_MODEL_PROVIDER,
	targetPath,
} from "@earendil-works/pi-roam/v1/testing";
import { type Drawing, everyOf, labelOf, partNamed, piecesOf, readDrawing } from "../drawing.ts";
import { placeLabels } from "../label-places.ts";
import { checkSlide, withoutLostLinks } from "../slide-check.ts";
import { pluginWithFakeVoice } from "./fake-voice.ts";
import { DRAWN, makeWalkthrough } from "./sample.ts";

function drawingOf(inside: string): Drawing {
	const read = readDrawing(`<svg viewBox="0 0 400 300">${inside}</svg>`);
	assert.ok(read.kind === "drawing", JSON.stringify(read));
	return read.drawing;
}
const whyNot = (source: string) => {
	const read = readDrawing(source);
	return read.kind === "broken" ? read.why : undefined;
};

describe("a drawing", () => {
	it("has parts by the names of its groups, from back to front", () => {
		const { view, parts, shapes } = drawingOf(
			`<!-- <g id="no"> --><g id="Wax_Pool"><g><path d="M0 0 L9 9" stroke-width='2'/></g></g><circle id="flame" r="4"/>`,
		);
		assert.deepEqual(view, { x: 0, y: 0, width: 400, height: 300 });
		assert.deepEqual(parts, ["wax-pool", "flame"]);
		assert.deepEqual(everyOf(shapes)[2]!.attributes, { d: "M0 0 L9 9", "stroke-width": "2" });
		assert.equal(labelOf("wax-pool"), "Wax pool");
		assert.equal(partNamed(parts, "wax"), "wax-pool");
		assert.equal(partNamed(parts, "ax"), undefined);
	});
	it("keeps nothing that could act, load or cover", () => {
		const { shapes, parts } = drawingOf(
			`<script>alert(1)</script><style>* { fill: red }</style>
			<foreignObject><g id="in"><rect width="1"/></g></foreignObject><image href="https://example.com/a.png"/>
			<use href="#a"/><a href="javascript:alert(1)"><rect/></a><text x="1">Label</text>
			<g id="a" onclick="alert(1)" style="background: url(//example.com)"><rect width="4" onload="alert(1)" href="#x"
				fill="url(https://example.com/a)" stroke="u\\72l(#a)" filter="url(#f)" clip-path="url(#c)" class="player"/>
				<animate attributeName="href"/></g>
			<defs><clipPath id="c"><rect height="1"/></clipPath></defs>`,
		);
		assert.deepEqual(
			everyOf(shapes).map(({ name, attributes }) => [name, attributes]),
			[
				["g", {}],
				["rect", { width: "4", "clip-path": "url(#c)" }],
				["defs", {}],
				["clipPath", { id: "c" }],
				["rect", { height: "1" }],
			],
		);
		assert.deepEqual(parts, ["a"]);
		assert.ok(everyOf(shapes).every(({ flows }) => !flows));
	});
	it("shows where something moves", () => {
		assert.equal(drawingOf(`<path id="heat" class="flow" d="M0 0 L9 9"/>`).shapes[0]!.flows, true);
	});
	it("says what is wrong with it", () => {
		const svg = (inside: string) => `<svg viewBox="0 0 4 3">${inside}</svg>`;
		assert.match(whyNot("A candle")!, /begin with <svg>/);
		assert.match(whyNot(`<svg width="4"><g id="a"><rect/></g></svg>`)!, /viewBox/);
		assert.match(whyNot(svg(`<g id="a"><rect/>`))!, /<\/svg> closes nothing: <g> is open/);
		assert.match(whyNot(`<svg viewBox="0 0 4 3"><g id="a"><rect/></g>`)!, /<svg> isn't closed/);
		assert.match(whyNot(svg(`<g id="a"><rect width=4/></g>`))!, /can't be read: "<rect width=4\/>"/);
		assert.match(whyNot(svg(`<g id="a"></g>`))!, /no shapes/);
		assert.match(whyNot(svg(`<rect/>`))!, /none of its parts has a name/);
		assert.match(whyNot(svg(`${"<g>".repeat(30)}<rect/>${"</g>".repeat(30)}`))!, /deep/);
	});
});

describe("a slide with a drawing", () => {
	it("is Markdown and drawings in their order", () => {
		assert.deepEqual(piecesOf("One\n\n```svg\n<svg/>\n```\nTwo\n\n```js\n```"), [
			{ kind: "text", source: "One\n\n" },
			{ kind: "drawing", source: "<svg/>\n" },
			{ kind: "text", source: "\nTwo\n\n```js\n```" },
		]);
	});
	it("is pointed at by its parts, not by how it is written", () => {
		checkSlide(DRAWN);
		const { lost } = withoutLostLinks({ ...DRAWN, narration: "The [water](#water), the [line](#path)." });
		assert.deepEqual(lost, ["its narration points at #path, but the slide shows no such words"]);
	});
	it("is refused when the drawing can't be read", () => {
		assert.throws(
			() => checkSlide({ ...DRAWN, body: "```svg\n<svg>\n```" }),
			/drawing can't be drawn: its <svg> needs/,
		);
	});
});

describe("labels", () => {
	const at = (part: string, x: number, y: number) => ({ part, x, y, height: 20 });
	it("stand on the side of what they name, apart from each other", () => {
		assert.deepEqual(placeLabels([at("a", 10, 50), at("b", 90, 50), at("c", 95, 52)], 100, 200, 5), [
			{ part: "a", side: "left", y: 50 },
			{ part: "b", side: "right", y: 50 },
			{ part: "c", side: "right", y: 75 },
		]);
	});
	it("share the sides when all is in the middle, and stay beside the drawing", () => {
		const places = placeLabels([at("a", 50, 0), at("b", 50, 98), at("c", 50, 99), at("d", 50, 100)], 100, 100, 5);
		assert.deepEqual(
			places.toSorted((a, b) => a.part.localeCompare(b.part)),
			[
				{ part: "a", side: "right", y: 10 },
				{ part: "b", side: "left", y: 65 },
				{ part: "c", side: "right", y: 90 },
				{ part: "d", side: "left", y: 90 },
			],
		);
	});
});

const shots = process.env.WALKTHROUGH_SHOTS;
for (const [name, viewport] of [
	["desktop", DESKTOP],
	["phone", PHONE],
] as const)
	it(`shows its labels as the voice comes to them, on a ${name}`, { skip: BROWSER_SKIP }, async () => {
		const plugin = await pluginWithFakeVoice();
		const page = await openPage({ plugins: [plugin, TEST_MODEL_PROVIDER], as: owner, viewport }, context);
		try {
			const { browser } = page;
			const { pi, walkthrough } = await makeWalkthrough(page.server, [DRAWN]);
			await page.open(targetPath([pi], { kind: "thing", workspace: pi, thing: walkthrough }));
			await browser.wait(`document.querySelectorAll("[data-drawing] [data-label]").length === 2`);
			// In sight as a whole, beside the drawing.
			const outside = await browser.evaluate(`(() => {
				const paper = document.querySelector("[data-drawing] > svg").getBoundingClientRect();
				return [...document.querySelectorAll("[data-label]")].every((label) => {
					const { left, right, top, bottom } = label.getBoundingClientRect();
					return left >= 0 && right <= innerWidth && (right <= paper.left || left >= paper.right) &&
						top >= paper.top - 1 && bottom <= paper.bottom + 1;
				});
			})()`);
			assert.equal(outside, true);
			await browser.wait(`document.querySelector("[data-playable]") !== null`);
			await browser.click('[aria-label="Play"]');
			await browser.wait(
				`document.querySelector('[data-label][data-id="water"][data-current]') !== null &&
				document.querySelector('[data-label][data-id="hot-steam"][data-later]') !== null`,
			);
			if (shots) await browser.screenshot(join(shots, `drawing-${name}.png`));
			await browser.wait(`document.querySelector('[data-label][data-id="hot-steam"][data-current]') !== null`);
			assert.deepEqual(browser.errors, []);
		} finally {
			await page.close(context);
			await rm(plugin, { recursive: true, force: true });
		}
	});
