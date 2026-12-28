// The player in a real browser, with a real server behind it (`npm run test:page`). Set WALKTHROUGH_SHOTS to a folder to
// keep screenshots.
import assert from "node:assert/strict";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { after, before, it } from "node:test";
import { type Ctx, BACKGROUND_CONTEXT as context, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import {
	BROWSER_SKIP,
	DESKTOP,
	openPage,
	owner,
	PHONE,
	TEST_MODEL_PROVIDER,
	targetPath,
} from "@earendil-works/pi-roam/v1/testing";
import { pluginWithFakeVoice, SAID_LATER } from "./fake-voice.ts";
import { makeSession, makeWalkthrough, SAMPLE, slide, type Writing, writing } from "./sample.ts";

const shots = process.env.WALKTHROUGH_SHOTS;

let plugin: string;
before(async () => {
	if (!BROWSER_SKIP) plugin = await pluginWithFakeVoice();
});
after(async () => {
	if (!BROWSER_SKIP) await rm(plugin, { recursive: true, force: true });
});

for (const [name, viewport, colorScheme] of [
	["desktop", DESKTOP, "light"],
	["phone", PHONE, "dark"],
] as const)
	it(`plays every slide after one press, pointing as it speaks, on a ${name}`, { skip: BROWSER_SKIP }, async () => {
		const page = await openPage(
			{ plugins: [plugin, TEST_MODEL_PROVIDER], as: owner, viewport, colorScheme },
			context,
		);
		try {
			const { browser } = page;
			const shot = async (step: string) => {
				if (shots) await browser.screenshot(join(shots, `${name}-${step}.png`));
			};
			const { pi, walkthrough } = await makeWalkthrough(page.server, SAMPLE);
			await page.open(targetPath([pi], { kind: "thing", workspace: pi, thing: walkthrough }));
			await browser.wait(`document.querySelector("[data-playable]") !== null`);
			await shot("1-open");
			await browser.evaluate(WATCH);
			await browser.click('[aria-label="Play"]');
			await browser.wait(`document.querySelector('[data-line="46"]') !== null`);
			await shot("2-code");
			await browser.wait(`document.querySelector("svg [data-id]") !== null`);
			await shot("3-diagram");
			// The walkthrough isn't finished: at its end the player waits for more.
			await browser.wait(
				`document.querySelector('[role="status"]')?.textContent.startsWith("That’s all so far") === true`,
			);
			await browser.wait("watched.length >= 6");
			await shot("4-more");
			assert.deepEqual(await browser.evaluate("watched"), [
				"2 reads: 42",
				"2 updates: 46 47 48 49",
				"2 zero: Zero rows",
				"2 tries: 50",
				"3 running: Running",
				"3 back: Waiting",
			]);
			assert.deepEqual(browser.errors, []);
			assert.deepEqual(page.server.errors, []);
		} finally {
			await page.close(context);
		}
	});

it("stops for a question and hands it to the session's agent", { skip: BROWSER_SKIP }, async () => {
	const page = await openPage({ plugins: [plugin, TEST_MODEL_PROVIDER], as: owner, viewport: DESKTOP }, context);
	const { browser, server } = page;
	try {
		const shot = async (step: string) => {
			if (shots) await browser.screenshot(join(shots, `ask-${step}.png`));
		};
		const session = await makeSession(server, ["Then both try again."]);
		const narration = `First part here.\n\nSecond part, ${"which goes on ".repeat(20)}`;
		const { pi, walkthrough } = await makeWalkthrough(
			server,
			[{ title: "One winner", body: "", code: null, narration }],
			session,
		);
		await page.open(targetPath([pi, session], { kind: "thing", workspace: session, thing: walkthrough }));
		await browser.wait(`document.querySelector("[data-playable]") !== null`);
		await browser.click('[aria-label="Play"]');
		await browser.wait(`document.querySelector('[data-paragraph="1"] [data-now]') !== null`);
		await browser.click('[aria-label="Ask about this slide"]');
		await browser.wait(`document.querySelector('[aria-label="Play"]') !== null`);
		await browser.type("[data-question]", "What if <both> lose?");
		await shot("1-question");
		await browser.click("[data-ask]");
		await browser.wait(`document.querySelector("[data-asked]") !== null`);
		await shot("2-asked");
		await page.open(targetPath([pi, session], { kind: "workspace", workspace: session }));
		await browser.wait(`document.body.textContent.includes("Then both try again.")`);
		await shot("3-chat");
		assert.deepEqual(browser.errors, []);
		assert.deepEqual(server.errors, []);
	} finally {
		await page.close(context);
	}
});

it(
	"goes on with a slide that is written after the end, stops at the last one, and starts over",
	{ skip: BROWSER_SKIP },
	async () => {
		const page = await openPage({ plugins: [plugin, TEST_MODEL_PROVIDER], as: owner, viewport: DESKTOP }, context);
		const { browser, server } = page;
		try {
			const { pi, walkthrough } = await makeWalkthrough(server, [slide("One", "Just this.")]);
			const write = <T>(change: (write: Writing, ctx: Ctx<PiRoamPrincipal>) => Promise<T>) =>
				writing(server, pi, walkthrough, change);
			await page.open(targetPath([pi], { kind: "thing", workspace: pi, thing: walkthrough }));
			await browser.wait(`document.querySelector("[data-playable]") !== null`);
			await browser.click('[aria-label="Play"]');
			await browser.wait(
				`document.querySelector('[role="status"]')?.textContent.startsWith("That’s all so far") === true`,
			);
			await write((to, ctx) =>
				to.add({ slides: [slide("Two", "And one more of these."), slide("Three", "The end.")] }, ctx),
			);
			await write((to, ctx) => to.setFinished({ finished: true }, ctx));
			await browser.wait(titled("Three"));
			await browser.wait(`document.querySelector('[aria-label="Play"]') !== null`);
			await browser.click('[aria-label="Play"]');
			await browser.wait(titled("One"));
			await browser.wait(titled("Two"));
			await browser.click('[aria-label="Pause"]');
			// A word is where to go on from.
			await browser.click('[data-word="3"]');
			await browser.wait(`document.querySelector('[data-word="4"][data-now]') !== null`);
			await browser.wait(titled("Three"));
			assert.deepEqual(browser.errors, []);
			assert.deepEqual(server.errors, []);
		} finally {
			await page.close(context);
		}
	},
);

it("says so when a slide can't be said, and tries again when asked", { skip: BROWSER_SKIP }, async () => {
	const page = await openPage(
		{ plugins: [plugin, TEST_MODEL_PROVIDER], as: owner, viewport: PHONE, colorScheme: "light" },
		context,
	);
	const { browser, server } = page;
	try {
		const { pi, walkthrough } = await makeWalkthrough(server, [slide("One", SAID_LATER), slide("Two", "Fine.")]);
		await page.open(targetPath([pi], { kind: "thing", workspace: pi, thing: walkthrough }));
		await browser.wait(`document.body.textContent.includes("The voice for this slide could not be made.")`);
		if (shots) await browser.screenshot(join(shots, "failed.png"));
		await browser.click("[data-speak-again]");
		await browser.wait(`document.querySelector("[data-playable]") !== null`);
		assert.deepEqual(browser.errors, []);
	} finally {
		await page.close(context);
	}
});

const titled = (title: string) => `document.querySelector("[data-walkthrough] h2")?.textContent === "${title}"`;

/**
 * Keeps in `watched` each place the pointer takes: the slide's number, the word that was being said, and what lies
 * inside the frame, by its lines' numbers, its node or its bold words.
 */
const WATCH = `
	window.watched = [];
	(function look() {
		const mark = document.querySelector("[data-shown]");
		const word = document.querySelector("[data-word][data-now]");
		if (mark && word) {
			const slide = mark.parentElement.getBoundingClientRect();
			const [left, top, width, height] = ["insetInlineStart", "insetBlockStart", "inlineSize", "blockSize"].map((name) => parseFloat(mark.style[name]));
			const inside = [...mark.parentElement.querySelectorAll("[data-line], strong, svg [data-id]")].filter((e) => {
				const r = e.getBoundingClientRect();
				return r.top - slide.top >= top - 1 && r.bottom - slide.top <= top + height + 1 && r.left - slide.left >= left - 1 && r.right - slide.left <= left + width + 1;
			});
			const at = inside.map((e) => e.dataset.line ?? e.textContent.trim()).join(" ");
			const number = document.querySelectorAll('[data-state="played"]').length + 1;
			const last = window.watched.at(-1);
			if (last === undefined || !last.startsWith(number + " ") || !last.endsWith(": " + at)) window.watched.push(number + " " + word.textContent + ": " + at);
		}
		requestAnimationFrame(look);
	})();
`;
