// What a person does to the player while it plays, in a real browser (`npm run test:page`): scrolling, keys, waiting for
// a sound, and a slide that goes away.
import assert from "node:assert/strict";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { after, before, it } from "node:test";
import { BACKGROUND_CONTEXT as context, until, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { ServerRuntime, Things } from "@earendil-works/pi-roam/v1/server";
import {
	BROWSER_SKIP,
	callAnswer,
	DESKTOP,
	openPage,
	owner,
	PHONE,
	TEST_MODEL_PROVIDER,
	targetPath,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import type { Slide, SlideText, WalkthroughId } from "../contract.ts";
import { ENDLESS, pluginWithFakeVoice } from "./fake-voice.ts";
import { makeSession, makeWalkthrough, slide, writing } from "./sample.ts";

let plugin: string;
before(async () => {
	if (!BROWSER_SKIP) plugin = await pluginWithFakeVoice();
});
after(async () => {
	if (!BROWSER_SKIP) await rm(plugin, { recursive: true, force: true });
});

const shots = process.env.WALKTHROUGH_SHOTS;
const PLAY = '[aria-label="Play"]';
const PLAYABLE = `document.querySelector("[data-playable]") !== null`;
const titled = (title: string) => `document.querySelector("[data-walkthrough] h2")?.textContent === "${title}"`;
const audio = (what: string) => `document.querySelector("audio").${what}`;
const TALL = [...Array(120).keys()].map((at) => `const line${at + 1} = ${at + 1};`).join("\n");

/** A page with a walkthrough of `slides` on it, for `work`. */
async function onPage(
	slides: readonly SlideText[],
	viewport: typeof DESKTOP,
	work: (
		page: Awaited<ReturnType<typeof openPage>>,
		at: { readonly pi: WorkspaceId; readonly walkthrough: WalkthroughId },
	) => Promise<void>,
) {
	const page = await openPage({ plugins: [plugin, TEST_MODEL_PROVIDER], as: owner, viewport }, context);
	try {
		const { pi, walkthrough } = await makeWalkthrough(page.server, slides);
		await page.open(targetPath([pi], { kind: "thing", workspace: pi, thing: walkthrough }));
		await work(page, { pi, walkthrough });
		assert.deepEqual(page.browser.errors, []);
	} finally {
		await page.close(context);
	}
}

it("brings into view what the voice points at, then lets the person scroll", { skip: BROWSER_SKIP }, async () => {
	const code = { path: "lines.ts", first: 1, text: TALL };
	const narration = `[Up](#1-2) here it starts and [down](#110-112) there it ends ${"and goes on ".repeat(20)}`;
	await onPage([{ title: "Tall", body: "", code, narration }], DESKTOP, async ({ browser }) => {
		await browser.wait(PLAYABLE);
		await browser.click(PLAY);
		await browser.wait(`(() => {
			const line = document.querySelector('[data-line="111"]').getBoundingClientRect();
			const stage = document.querySelector("article").parentElement.getBoundingClientRect();
			return line.top >= stage.top && line.bottom <= stage.bottom;
		})()`);
		await browser.evaluate(`document.querySelector("article").parentElement.scrollTo(0, 0)`);
		// A new line on the slide is what colored code and a drawn diagram are: a change that moves nothing.
		await browser.evaluate(`document.querySelector("article pre").append(document.createElement("i"))`);
		await browser.wait(`document.querySelector('[data-word="16"][data-now]') !== null`);
		assert.equal(await browser.evaluate(`document.querySelector("article").parentElement.scrollTop`), 0);
	});
});

it("keeps the word that is said in view on a phone", { skip: BROWSER_SKIP }, async () => {
	await onPage([slide("Long", "one two three four five ".repeat(30))], PHONE, async ({ browser }) => {
		await browser.wait(PLAYABLE);
		await browser.click(PLAY);
		await browser.evaluate(`${audio("currentTime")} = 25`);
		await browser.wait(`(() => {
			const word = document.querySelector("[data-word][data-now]");
			const box = document.querySelector("[data-playable]");
			if (Number(word?.dataset.word) < 100 || box.scrollTop === 0) return false;
			const [inner, outer] = [word.getBoundingClientRect(), box.getBoundingClientRect()];
			return inner.top >= outer.top - 1 && inner.bottom <= outer.bottom + 1;
		})()`);
	});
});

it("plays nothing in place of a sound that isn't there yet", { skip: BROWSER_SKIP }, async () => {
	await onPage([slide("One", "word ".repeat(40)), slide("Two", ENDLESS)], DESKTOP, async ({ browser }) => {
		await browser.wait(PLAYABLE);
		await browser.click(PLAY);
		await browser.wait(`${audio("currentTime")} > 0.3`);
		await browser.click('[aria-label="Next slide"]');
		await browser.wait(titled("Two"));
		await browser.click('[aria-label="Pause"]');
		await browser.click(PLAY);
		await browser.wait(`document.querySelector('[aria-label="Pause"]') !== null`);
		await new Promise((resolve) => setTimeout(resolve, 400));
		assert.equal(await browser.evaluate(audio("currentTime")), 0);
	});
});

it("lets Space press the button that has the focus, and play elsewhere", { skip: BROWSER_SKIP }, async () => {
	await onPage([slide("One", "word ".repeat(40)), slide("Two", "word ".repeat(40))], DESKTOP, async ({ browser }) => {
		const space = async () => {
			const key = { key: " ", code: "Space", windowsVirtualKeyCode: 32 };
			await browser.call("Input.dispatchKeyEvent", { type: "keyDown", text: " ", ...key });
			await browser.call("Input.dispatchKeyEvent", { type: "keyUp", ...key });
		};
		await browser.wait(PLAYABLE);
		await browser.evaluate(`document.querySelector('[aria-label="Next slide"]').focus()`);
		await space();
		await browser.wait(titled("Two"));
		assert.equal(await browser.evaluate(audio("paused")), true);
		await browser.evaluate(`document.querySelector('${PLAY}').focus()`);
		await space();
		await browser.wait(`${audio("currentTime")} > 0.1`);
		await space();
		await browser.wait(audio("paused"));
	});
});

it("goes on in place of a slide that is removed while it plays", { skip: BROWSER_SKIP }, async () => {
	const long = "word ".repeat(40);
	const slides = ["One", "Two", "Three"].map((title) => slide(title, long));
	await onPage(slides, DESKTOP, async ({ browser, server }, { pi, walkthrough }) => {
		await browser.wait(PLAYABLE);
		await browser.click(PLAY);
		await browser.click('[aria-label="Next slide"]');
		await browser.wait(titled("Two"));
		await writing(server, pi, walkthrough, async (write, ctx) => {
			const { rows } = await until(write.slides, ({ rows }) => rows.length === 3, ctx);
			await write.remove({ slide: rows[1]!.slide }, ctx);
		});
		await browser.wait(titled("Three"));
		await browser.wait(`${audio("currentTime")} > 0.1`);
	});
});

it("gets a sound again that the server lost", { skip: BROWSER_SKIP }, async () => {
	await onPage([], DESKTOP, async ({ browser, server }, { pi, walkthrough }) => {
		/** The slides' recordings once each has one that is not in `lost`. */
		const clips = (lost: readonly string[]) =>
			writing(server, pi, walkthrough, async (write, ctx) => {
				const now = (rows: readonly Slide[]) =>
					rows.flatMap(({ speech }) =>
						speech.kind === "ready" && !lost.includes(speech.clip) ? [speech.clip] : [],
					);
				const { rows } = await until(
					write.slides,
					({ rows }) => now(rows).length === 2,
					within("the slides' sound", ctx),
				);
				return now(rows);
			});
		await writing(server, pi, walkthrough, (write, ctx) =>
			write.add({ slides: [slide("One", "First."), slide("Two", "And then another.")] }, ctx),
		);
		const before = await clips([]);
		await browser.wait(titled("One"));
		const { value } = await server.host.registry(ServerRuntime, context);
		await rm(join(value.cacheDir, "rahimnathwani.walkthroughs", "clips"), { recursive: true });
		await browser.reload();
		// The page asks for both slides' sound, and so the server finds out.
		await clips(before);
		await browser.wait(`${PLAYABLE} && ${audio("hasAttribute('src')")}`);
		await browser.click(PLAY);
		await browser.wait(titled("Two"));
		await browser.wait(`${audio("currentTime")} > 0.1`);
	});
});

it("is made in a chat and opened beside it", { skip: BROWSER_SKIP }, async () => {
	const page = await openPage({ plugins: [plugin, TEST_MODEL_PROVIDER], as: owner, viewport: DESKTOP }, context);
	const { browser, server } = page;
	try {
		const code = `
			const one = (end) => Object.entries(tools).find(([name]) => name.endsWith(end))[1];
			const slides = [{ title: "Why a lock?", body: "- **One** job\\n- **Two** workers", narration: "[Two workers](#two-workers) can claim one job." }];
			const { walkthrough } = await one("walkthrough__make")({ name: "The lock", slides });
			await one("workspace__open")({ thing: walkthrough });
			return walkthrough;`;
		const session = await makeSession(server, [callAnswer("codemode", { code }), "Here is the lock, explained."]);
		const pi = await server.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
		await page.open(targetPath([pi, session], { kind: "workspace", workspace: session }));
		await browser.type('[contenteditable="true"], textarea', "Explain the lock");
		await browser.enter();
		await browser.wait(`document.body.textContent.includes("Here is the lock, explained.")`);
		if (shots) await browser.screenshot(join(shots, "chat.png"));
		// Whoever asked for it doesn't have to press Play.
		await browser.wait(titled("Why a lock?"));
		await browser.wait(`document.querySelector("[data-shown]") !== null`);
		if (shots) await browser.screenshot(join(shots, "beside.png"));
		assert.deepEqual(browser.errors, []);
		assert.deepEqual(server.errors, []);
	} finally {
		await page.close(context);
	}
});
