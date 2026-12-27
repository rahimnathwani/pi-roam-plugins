// Files and voice notes, in both directions.
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type SessionId, until } from "@earendil-works/pi-roam/v1";
import { callAnswer, within } from "@earendil-works/pi-roam/v1/testing";
import { WhatsAppRelay } from "../own.ts";
import { instructions } from "../worker.ts";
import { ANN } from "./fake-whatsapp.ts";
import { Setup } from "./setup.ts";

const SEND_FILE = "rahimnathwani__whatsapp__number__send_file";

let s: Setup;
afterEach(() => s?.close());

it("stops a download at once, and reads no more of a file than it may", async () => {
	s = await Setup.linked(["Too large, then"]);
	const { whatsapp } = s;
	const stuck = whatsapp.say(ANN, { documentMessage: { fileName: "stuck.bin", caption: "read this" } });
	whatsapp.media.set(stuck, "never");
	await s.session();
	whatsapp.say(ANN, "/stop");
	assert.equal((await whatsapp.waitFor(1)).content.text, "Stopped.");
	const endless = whatsapp.say(ANN, { documentMessage: { fileName: "small.bin", fileLength: 10 } });
	whatsapp.media.set(endless, "endless");
	assert.equal((await whatsapp.waitFor(2)).content.text, "Too large, then");
	assert.ok(whatsapp.pulled.bytes < 60 * 2 ** 20, `${whatsapp.pulled.bytes} bytes read`);
	const inputs = await s.inputs(await s.session());
	assert.equal(inputs.length, 1, "what was stopped never reached the agent");
	assert.match(inputs[0].text, /small\.bin, not downloaded: larger than 50 MiB/);
});

it("lets the agent send a file from its machine with its tool, and tells it where it answers", async () => {
	const folder = await mkdtemp(join(tmpdir(), "whatsapp-files-"));
	try {
		const path = join(folder, "chart.png");
		await writeFile(path, "picture");
		s = await Setup.linked([
			callAnswer("codemode", {
				code: `return await tools.${SEND_FILE}(${JSON.stringify({ path, caption: "Sales" })});`,
			}),
			"There you go.",
		]);
		const { whatsapp } = s;
		whatsapp.say(ANN, "chart please");
		const [file, answer] = [await whatsapp.waitFor(1), await whatsapp.waitFor(2)];
		assert.deepEqual(file.content, { image: Buffer.from("picture"), mimetype: "image/png", caption: "Sales" });
		assert.equal(file.to, `${ANN.lid}@lid`);
		assert.equal(answer.content.text, "There you go.");
		assert.match(instructions({ chat: "direct", name: "", audience: null }), new RegExp(SEND_FILE));
	} finally {
		await rm(folder, { recursive: true, force: true });
	}
});

it("brings files and voice notes to the agent's machine, and sends files back", async () => {
	let heard: FormData | undefined;
	let authorization: string | undefined;
	const speech = createServer(async (request, response) => {
		const chunks: Buffer[] = [];
		for await (const chunk of request) chunks.push(chunk);
		authorization = request.headers.authorization;
		heard = await new Response(Buffer.concat(chunks), {
			headers: { "content-type": request.headers["content-type"]! },
		}).formData();
		response.end(JSON.stringify({ text: " Buy some milk. " }));
	});
	await new Promise<void>((resolve) => speech.listen(0, "127.0.0.1", resolve));
	try {
		s = await Setup.linked(["Got it", "Milk", "Lost"]);
		const { whatsapp } = s;
		const url = `http://127.0.0.1:${(speech.address() as AddressInfo).port}/v1`;
		await s.edit((edit, ctx) => edit.setSpeech({ url, model: "whisper-1", key: "secret-key" }, ctx));
		const shown = await s.withNumber((number, ctx) =>
			until(number.speech!, (now) => now !== null, within("the speech server", ctx)),
		);
		assert.deepEqual(shown, { url, model: "whisper-1", key: true }, "the key is never shown");

		const document = whatsapp.say(ANN, { documentMessage: { fileName: "../my notes.txt", caption: "read this" } });
		whatsapp.media.set(document, Buffer.from("the notes"));
		await whatsapp.waitFor(1);
		const voice = whatsapp.say(ANN, { audioMessage: { ptt: true, mimetype: "audio/ogg; codecs=opus" } });
		whatsapp.media.set(voice, Buffer.from("sound"));
		await whatsapp.waitFor(2);
		whatsapp.say(ANN, { imageMessage: { mimetype: "image/jpeg", caption: "look" } });
		await whatsapp.waitFor(3);
		const session = await s.session();
		const [notes, note, lost] = (await s.inputs(session)).map(({ text }) => text);

		const saved = /\[attachment: my_notes\.txt, saved at ([^\]]+)\]/.exec(notes)?.[1];
		assert.ok(saved, notes);
		assert.match(notes, /read this/);
		assert.equal(await readFile(saved, "utf8"), "the notes");
		assert.match(note, /\[voice note: voice\.ogg, saved at [^\]]+\]\nTranscribed: Buy some milk\./);
		assert.equal(heard?.get("model"), "whisper-1");
		assert.equal(authorization, "Bearer secret-key");
		assert.match(lost, /look\n\[attachment: photo\.jpg, not downloaded: gone from WhatsApp's servers\]/);

		// Another server must not get the first one's key.
		await s.edit((edit, ctx) => edit.setSpeech({ url: "http://127.0.0.1:9/v1", model: "m", key: "" }, ctx));
		await s.withNumber((number, ctx) =>
			until(number.speech!, (now) => now?.key === false, within("the key dropped", ctx)),
		);

		await sendFile(session, "chart.png", "picture", "Sales");
		assert.deepEqual((await whatsapp.waitFor(4)).content, {
			image: Buffer.from("picture"),
			mimetype: "image/png",
			caption: "Sales",
		});
		await sendFile(session, "report.pdf", "pages");
		assert.deepEqual((await whatsapp.waitFor(5)).content, {
			document: Buffer.from("pages"),
			fileName: "report.pdf",
			mimetype: "application/pdf",
		});
	} finally {
		speech.close();
		speech.closeAllConnections();
	}
});

function sendFile(session: SessionId, name: string, data: string, caption?: string) {
	return s.server.host.root(
		async (ctx) =>
			(await ctx.get(WhatsAppRelay, { session })).sendFile(
				{ name, data: new TextEncoder().encode(data), ...(caption ? { caption } : {}) },
				ctx,
			),
		context,
		{ principal: { kind: "worker", session } },
	);
}
