// The plugin as it is, without the stand-in, asks WhatsApp's real servers for a QR code (`npm run test:whatsapp`).
// Nothing is linked. Run it before a release and after an update of Baileys: the other tests replace the file that
// loads Baileys' connection, so only this one notices when Pi can't load it.
import assert from "node:assert/strict";
import { rm } from "node:fs/promises";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { TEST_MODEL_PROVIDER, testServer, within } from "@earendil-works/pi-roam/v1/testing";
import { ANN, copyOfPlugin, type startWhatsApp } from "./fake-whatsapp.ts";
import { Setup } from "./setup.ts";

const skip = process.env.WHATSAPP_REAL === "1" ? false : "reaches WhatsApp's servers (WHATSAPP_REAL=1)";

it("gets a QR code from WhatsApp", { skip }, async () => {
	const plugin = await copyOfPlugin();
	const server = await testServer({ plugins: [plugin, TEST_MODEL_PROVIDER] }, context);
	try {
		const setup = await Setup.on(server, undefined as unknown as Awaited<ReturnType<typeof startWhatsApp>>, []);
		await setup.edit(async (edit, ctx) => {
			await edit.setOwner({ owner: ANN.phone }, ctx);
			await edit.link({ phone: null }, ctx);
			const pairing = await until(edit.pairing, (now) => now !== null, within("a QR code", ctx));
			assert.ok(pairing?.kind === "qr" && pairing.text.length > 100);
			await edit.cancelLink({}, ctx);
		});
		await setup.status("unlinked");
	} finally {
		await server.close(context);
		await rm(plugin, { recursive: true, force: true });
	}
});
