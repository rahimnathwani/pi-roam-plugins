// Setting a number up on its Settings page, in a real browser (`npm run test:page`). Set WHATSAPP_SHOTS to a folder to keep screenshots.
import assert from "node:assert/strict";
import { join } from "node:path";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import {
	BROWSER_SKIP,
	type Browser,
	DESKTOP,
	openPage,
	owner,
	PHONE,
	TEST_MODEL_PROVIDER,
	targetPath,
} from "@earendil-works/pi-roam/v1/testing";
import { BOT, FRIENDS, startWhatsApp } from "./fake-whatsapp.ts";
import { Setup } from "./setup.ts";

const shots = process.env.WHATSAPP_SHOTS;

for (const [name, viewport, colorScheme] of [
	["phone", PHONE, "light"],
	["desktop", DESKTOP, "dark"],
] as const)
	it(`goes from an empty page to a connected number and a group, on a ${name}`, { skip: BROWSER_SKIP }, async () => {
		const whatsapp = await startWhatsApp();
		const page = await openPage(
			{ plugins: [whatsapp.plugin, TEST_MODEL_PROVIDER], as: owner, viewport, colorScheme },
			context,
		);
		try {
			const setup = await Setup.on(page.server, whatsapp, []);
			const { browser } = page;
			const shot = async (step: string) => {
				if (shots) await browser.screenshot(join(shots, `${name}-${step}.png`));
			};
			await page.open(
				targetPath([setup.pi], { kind: "thing", workspace: setup.pi, thing: setup.number }, { kind: "settings" }),
			);
			await step(browser, "owner");
			await shot("1-owner");
			await browser.type("[data-whatsapp-phone]", "+44 7700 900-123");
			await browser.click("[data-whatsapp-phone-save]");

			await step(browser, "unlinked");
			await shot("2-link");
			await browser.click("[data-whatsapp-link-code]");
			await browser.type("[data-whatsapp-phone]", "00 1 (555) 000-1111");
			await browser.click("[data-whatsapp-phone-save]");
			await browser.wait(`document.querySelector("[data-whatsapp-code]") !== null`);
			assert.equal(await browser.text("[data-whatsapp-code]"), "ABCD-1234");
			await shot("3-code");
			await browser.click("[data-whatsapp-cancel]");
			await step(browser, "unlinked");

			await browser.click("[data-whatsapp-link-qr]");
			await browser.wait(`document.querySelector("[data-whatsapp-qr] svg, [data-whatsapp-qr] canvas") !== null`);
			await shot("4-qr");
			whatsapp.latest().confirm();
			await step(browser, "connected");
			assert.match(await browser.text(`[data-whatsapp-step]`), new RegExp(`\\+${BOT.phone}`));

			await browser.wait(`document.querySelector('[data-whatsapp-group="${FRIENDS}"]') !== null`);
			await browser.click(`[data-whatsapp-group="${FRIENDS}"]`);
			await browser.wait(`document.querySelector('[data-whatsapp-everyone="${FRIENDS}"]') !== null`);
			await browser.click(`[data-whatsapp-everyone="${FRIENDS}"]`);
			await browser.wait(`document.querySelector('[data-whatsapp-everyone="${FRIENDS}"][data-on="true"]') !== null`);
			await shot("5-connected");
			const groups = await setup.withNumber(async (number) => number.groups!.value);
			assert.deepEqual(
				groups.filter(({ on }) => on).map(({ chat, audience }) => ({ chat, audience })),
				[{ chat: FRIENDS, audience: "everyone" }],
			);

			await browser.click("[data-whatsapp-speech]");
			await browser.type("[data-whatsapp-speech-url]", "https://speech.example/v1");
			await browser.type("[data-whatsapp-speech-model]", "whisper-1");
			await shot("6-speech");
			await browser.click("[data-whatsapp-speech-save]");
			await browser.wait(`document.querySelector('[data-whatsapp-speech="set"]') !== null`);
			await shot("7-end");
		} finally {
			await page.close(context);
			await whatsapp.close();
		}
	});

function step(browser: Browser, kind: string): Promise<void> {
	return browser.wait(`document.querySelector('[data-whatsapp-step="${kind}"]') !== null`);
}
