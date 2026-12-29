// What a person who asks for a walkthrough sees and hears, in a real browser (`npm run test:page`): it opens and plays
// before the agent has done anything, without a press.
import assert from "node:assert/strict";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { after, before, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { Things } from "@earendil-works/pi-roam/v1/server";
import {
	BROWSER_SKIP,
	DESKTOP,
	openPage,
	owner,
	PHONE,
	TEST_MODEL_PROVIDER,
	targetPath,
} from "@earendil-works/pi-roam/v1/testing";
import { pluginWithFakeVoice } from "./fake-voice.ts";
import { makeSession, OPENING } from "./sample.ts";

const shots = process.env.WALKTHROUGH_SHOTS;
let plugin: string;
before(async () => {
	if (!BROWSER_SKIP) plugin = await pluginWithFakeVoice();
});
after(async () => {
	if (!BROWSER_SKIP) await rm(plugin, { recursive: true, force: true });
});

for (const [name, viewport] of [
	["desktop", DESKTOP],
	["phone", PHONE],
] as const)
	it(`opens and plays by itself when it is asked for, on a ${name}`, { skip: BROWSER_SKIP }, async () => {
		const page = await openPage({ plugins: [plugin, TEST_MODEL_PROVIDER], as: owner, viewport }, context);
		const { browser, server } = page;
		try {
			// The opening's writer and the agent ask the same model: either gets the same answer.
			const session = await makeSession(server, [OPENING]);
			const pi = await server.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
			await page.open(targetPath([pi, session], { kind: "workspace", workspace: session }));
			await browser.type('[contenteditable="true"], textarea', "Make a walkthrough of how widgets work");
			const asked = Date.now();
			// On a phone Enter starts a new line.
			await browser.click('[aria-label="Send"]');
			await browser.wait(`document.querySelector("[data-walkthrough] h2")?.textContent === "How widgets work"`);
			const shown = Date.now() - asked;
			await browser.wait(`document.querySelector("audio")?.currentTime > 0`);
			const heard = Date.now() - asked;
			if (shots) {
				console.log(`${name}: shown after ${shown} ms, heard after ${heard} ms`);
				await browser.screenshot(join(shots, `opening-${name}-1.png`));
			}
			await browser.wait(`document.querySelector("[data-later]") !== null`);
			if (shots) await browser.screenshot(join(shots, `opening-${name}-2.png`));
			await browser.wait(
				`document.querySelector("svg.pele") !== null && document.querySelector("[data-later]") === null`,
			);
			if (shots) await browser.screenshot(join(shots, `opening-${name}-3.png`));
			await browser.wait(`document.querySelector("[data-walkthrough] h2")?.textContent === "What to watch for"`);
			// The agent's run is over, so nothing more is waited for.
			await browser.wait(`document.querySelector('[aria-label="Play"]') !== null`);
			assert.deepEqual(browser.errors, []);
			assert.deepEqual(server.errors, []);
		} finally {
			await page.close(context);
		}
	});
