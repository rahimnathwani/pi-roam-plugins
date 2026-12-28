// Applying the plugin again and again leaves nothing of its old code behind (`npm run test:page`).
import assert from "node:assert/strict";
import { rm } from "node:fs/promises";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { BROWSER_SKIP, hotSwapProbe } from "@earendil-works/pi-roam/v1/testing";
import { pluginWithFakeVoice } from "./fake-voice.ts";

it("is collected once it was replaced", { skip: BROWSER_SKIP }, async () => {
	const plugin = await pluginWithFakeVoice();
	try {
		const report = await hotSwapProbe({ lane: "idle", plugins: [plugin] }, context);
		assert.deepEqual([...report.retained, ...report.applyFailures], [], report.text);
	} finally {
		await rm(plugin, { recursive: true, force: true });
	}
});
