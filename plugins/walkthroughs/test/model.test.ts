// Getting the voice's model when the network doesn't bring what it should.
import assert from "node:assert/strict";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, it, mock } from "node:test";
import { getModel } from "../voice/model.ts";

let folder: string;
beforeEach(async () => {
	folder = await mkdtemp(join(tmpdir(), "walkthroughs-model-"));
});
afterEach(async () => {
	mock.restoreAll();
	await rm(folder, { recursive: true, force: true });
});

const get = () => getModel(folder, () => {}, new AbortController().signal);

it("keeps no file that is another than it should be", async () => {
	mock.method(globalThis, "fetch", async () => new Response("a page to sign in to this network"));
	await assert.rejects(get(), /model_quantized.onnx: it is not the file it should be/);
	assert.deepEqual(await readdir(folder), []);
});

it("says what the server answered", async () => {
	mock.method(globalThis, "fetch", async () => new Response("", { status: 503 }));
	await assert.rejects(get(), /model_quantized.onnx: the server answered 503/);
});
