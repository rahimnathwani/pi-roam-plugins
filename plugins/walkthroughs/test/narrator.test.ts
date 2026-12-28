// The narrator on a real server: what waits for its sound gets it, whatever happens to Pi, its cache or the slide.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, readdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context, until, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import {
	refused,
	TEST_MODEL_PROVIDER,
	type TestServer,
	testServer,
	thingsStore,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { SLIDES_PER_CALL, type Slide, type WalkthroughId } from "../contract.ts";
import { ENDLESS, OFFLINE, pluginWithFakeVoice } from "./fake-voice.ts";
import { makeWalkthrough, slide, writing } from "./sample.ts";

let plugin: string;
let t: TestServer;
beforeEach(async () => {
	plugin = await pluginWithFakeVoice();
	t = await testServer({ plugins: [plugin, TEST_MODEL_PROVIDER] }, context);
});
afterEach(async () => {
	await t?.close(context);
	await rm(plugin, { recursive: true, force: true });
});

async function cache(): Promise<string> {
	const { value } = await t.host.registry(ServerRuntime, context);
	return join(value.cacheDir, "rahimnathwani.walkthroughs");
}

/** The folder with the sound of a walkthrough. */
const clipsOf = async (walkthrough: WalkthroughId) => join(await cache(), "clips", walkthrough);

const clipOf = ({ speech }: Slide) => (speech.kind === "ready" ? speech.clip : undefined);

/** The slides once `done` holds for each of them. */
const slides = (pi: WorkspaceId, walkthrough: WalkthroughId, done: (slide: Slide) => boolean) =>
	writing(t, pi, walkthrough, async (write, ctx) => {
		const { rows } = await until(
			write.slides,
			({ rows }) => rows.length > 0 && rows.every(done),
			within("the slides' sound", ctx),
		);
		return rows;
	});
const said = ({ speech }: Slide) => speech.kind === "ready";

it("goes on by itself after a restart, though no one looks", async () => {
	const texts = [...Array(SLIDES_PER_CALL).keys()].map((at) => slide(`Slide ${at}`, `This is number ${at}.`));
	const { walkthrough } = await makeWalkthrough(t, texts);
	t = await t.restart(context);
	const folder = await clipsOf(walkthrough);
	let count = 0;
	while (count < texts.length) {
		count = (await readdir(folder).catch(() => [])).filter((name) => name.endsWith(".mp3")).length;
		await new Promise((resolve) => setTimeout(resolve, 50));
	}
});

it("shows every slide of a long walkthrough, in order", async () => {
	const { pi, walkthrough } = await makeWalkthrough(t, [slide("0", "One.")]);
	const titles = [...Array(70).keys()].map((at) => String(at + 1));
	for (let at = 0; at < titles.length; at += SLIDES_PER_CALL)
		await writing(t, pi, walkthrough, (write, ctx) =>
			write.add({ slides: titles.slice(at, at + SLIDES_PER_CALL).map((title) => slide(title, "One.")) }, ctx),
		);
	const rows = await writing(
		t,
		pi,
		walkthrough,
		async (write, ctx) =>
			(await until(write.slides, ({ rows }) => rows.length === 71, within("71 slides", ctx))).rows,
	);
	assert.deepEqual(
		rows.map(({ title }) => title),
		["0", ...titles],
	);
});

it("says a slide by its last words, though they changed while it was said", async () => {
	const { pi, walkthrough } = await makeWalkthrough(t, [slide("A", "One two three four five six seven.")]);
	const [first] = await slides(pi, walkthrough, () => true);
	await writing(t, pi, walkthrough, (write, ctx) =>
		write.revise({ slide: first!.slide, change: { narration: "Eight nine." } }, ctx),
	);
	const [{ speech }] = (await slides(pi, walkthrough, said)) as [Slide];
	assert.deepEqual(speech.kind === "ready" && speech.starts, [[0, 0.25]]);
	assert.equal((await readdir(await clipsOf(walkthrough))).length, 1);
});

it("keeps a slide's sound when only what it shows changed", async () => {
	const { pi, walkthrough } = await makeWalkthrough(t, [slide("A", "One.")]);
	const [before] = await slides(pi, walkthrough, said);
	await writing(t, pi, walkthrough, (write, ctx) =>
		write.revise({ slide: before!.slide, change: { title: "B" } }, ctx),
	);
	const [after] = await slides(pi, walkthrough, ({ title }) => title === "B");
	assert.equal(clipOf(after!), clipOf(before!));
});

it("says everything anew in another voice, and keeps no sound of the old one", async () => {
	const { pi, walkthrough } = await makeWalkthrough(t, [slide("A", "One."), slide("B", "Two.")]);
	const before = new Set((await slides(pi, walkthrough, said)).map(clipOf));
	await writing(t, pi, walkthrough, (write, ctx) => write.setVoice({ voice: "am_puck" }, ctx));
	const after = await slides(pi, walkthrough, (one) => said(one) && !before.has(clipOf(one)));
	const folder = await clipsOf(walkthrough);
	const wanted = after.map((one) => `${clipOf(one)}.mp3`).sort();
	while (JSON.stringify((await readdir(folder)).sort()) !== JSON.stringify(wanted))
		await new Promise((resolve) => setTimeout(resolve, 20));
});

it("makes the sound again that is gone from the cache", async () => {
	const { pi, walkthrough } = await makeWalkthrough(t, [slide("A", "One.")]);
	const [before] = await slides(pi, walkthrough, said);
	await rm(await clipsOf(walkthrough), { recursive: true });
	const get = () => writing(t, pi, walkthrough, (write, ctx) => write.clip({ slide: before!.slide }, ctx));
	await refused(get(), "invalid", "speechWaiting");
	await slides(pi, walkthrough, (one) => said(one) && clipOf(one) !== clipOf(before!));
	assert.ok((await get()).mp3.length > 0);
});

it("removes a walkthrough's sound with it", async () => {
	const { pi, walkthrough } = await makeWalkthrough(t, [slide("A", "One.")]);
	await slides(pi, walkthrough, said);
	const folder = await clipsOf(walkthrough);
	assert.equal((await readdir(folder)).length, 1);
	await (await thingsStore(t.host, context)).remove({ workspace: pi, thing: walkthrough }, context);
	while (existsSync(folder)) await new Promise((resolve) => setTimeout(resolve, 20));
});

it("lets Pi stop at once while a slide is being said", async () => {
	const { pi, walkthrough } = await makeWalkthrough(t, [slide("A", ENDLESS)]);
	await slides(pi, walkthrough, () => true);
	await new Promise((resolve) => setTimeout(resolve, 300));
	const start = performance.now();
	t = await t.restart(context);
	assert.ok(performance.now() - start < 5_000);
	await writing(t, pi, walkthrough, async (write, ctx) => {
		const { rows } = await until(write.slides, ({ rows }) => rows.length > 0, ctx);
		assert.equal(rows[0]!.speech.kind, "waiting");
	});
});

it("says that the voice didn't come, and gets it when asked again", async () => {
	const mark = join(await cache(), OFFLINE);
	await mkdir(await cache(), { recursive: true });
	await writeFile(mark, "");
	const { pi, walkthrough } = await makeWalkthrough(t, [slide("A", "One.")]);
	await writing(t, pi, walkthrough, async (write, ctx) => {
		await until(write.narrator, ({ kind }) => kind === "failed", within("the failure", ctx));
		await rm(mark);
		await write.speakFailed(ctx);
	});
	await slides(pi, walkthrough, said);
});

it("puts slides where they belong when some are added, removed and rearranged", async () => {
	const { pi, walkthrough } = await makeWalkthrough(t, [slide("A", "One."), slide("D", "Four.")]);
	const now = async () => slides(pi, walkthrough, () => true);
	const titles = async () => (await now()).map(({ title }) => title).join("");
	const [a] = await now();
	const [b, c] = await writing(t, pi, walkthrough, (write, ctx) =>
		write.add({ slides: [slide("B", "Two."), slide("C", "Three.")], after: a!.slide }, ctx),
	);
	assert.equal(await titles(), "ABCD");
	await writing(t, pi, walkthrough, (write, ctx) => write.remove({ slide: b! }, ctx));
	await writing(t, pi, walkthrough, (write, ctx) => write.add({ slides: [slide("E", "Five.")], after: c! }, ctx));
	assert.equal(await titles(), "ACED");
	const order = (await now()).map(({ slide }) => slide).reverse();
	await writing(t, pi, walkthrough, (write, ctx) => write.arrange({ order }, ctx));
	assert.equal(await titles(), "DECA");
	await refused(
		writing(t, pi, walkthrough, (write, ctx) => write.arrange({ order: order.slice(1) }, ctx)),
		"invalid",
	);
});
