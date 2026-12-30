// The agents' tools, called by a scripted model in a real session, and what comes of them on the server.
import assert from "node:assert/strict";
import { mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type FolderPath, until, withTicks } from "@earendil-works/pi-roam/v1";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import {
	builtInPlugin,
	owner,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { type WalkthroughId, WalkthroughKind } from "../contract.ts";
import { pluginWithFakeVoice, UNSAYABLE } from "./fake-voice.ts";

let folder: string;
let plugin: string;
let t: TestServer;
let h: TestHarness;
beforeEach(async () => {
	folder = await realpath(await mkdtemp(join(tmpdir(), "walkthroughs-code-")));
	plugin = await pluginWithFakeVoice();
	t = await testServer({ plugins: [plugin, TEST_MODEL_PROVIDER] }, context);
	const machine = await until(
		(await t.host.get(OneThing, { kind: ThisDevice.name }, context)).thing,
		(id) => id !== "",
		within("this device", context),
	);
	const location = { machine: machine as MachineId, folder: folder as FolderPath };
	h = await testHarness(t, { plugins: [plugin, builtInPlugin("environments")], location }, context);
});
afterEach(async () => {
	try {
		await h?.close(context);
	} finally {
		await t?.close(context);
		await rm(plugin, { recursive: true, force: true });
		await rm(folder, { recursive: true, force: true });
	}
});

/** Runs `code` as the agent does, `w` being the walkthrough tools, and answers what it returned or its error. */
async function script(code: string): Promise<string> {
	h.respond([
		fauxAssistantMessage(
			[
				fauxToolCall("codemode", {
					code: `const w = Object.fromEntries(["make","add","revise","remove","arrange","finish","read"].map((name) => [name, tools["rahimnathwani__walkthroughs__walkthrough__" + name]]));\n${code}`,
				}),
			],
			{ stopReason: "toolUse" },
		),
		fauxAssistantMessage([fauxText("Done.")]),
	]);
	await h.ask("Go on.", context);
	return h.results().at(-1)!.text;
}

const answerOf = (text: string) => JSON.parse(text.slice(text.indexOf("{")));

it("writes a walkthrough with lines of a file, and every slide gets its sound", async () => {
	await writeFile(join(folder, "lock.ts"), "one\ntwo\ntakeLock();\nread();\nfive\n");
	const made = answerOf(
		await script(`
			const { walkthrough, slides } = await w.make({ name: "The lock", slides: [{ title: "Why a lock?", narration: "Two workers can claim one job." }] });
			await w.add({ walkthrough, slides: [{ title: "Lock first", code: { path: "lock.ts", first: 3, last: 4 }, narration: "It [takes the lock](#3) first." }] });
			await w.finish({ walkthrough });
			return { walkthrough, slides };`),
	);
	const walkthrough = made.walkthrough as WalkthroughId;
	assert.deepEqual(
		made.slides.map(({ seconds }: { seconds: number }) => seconds),
		[2],
	);
	await t.host.root(
		async (ctx) => {
			const held = await ctx.get(WalkthroughKind.contract, { workspace: h.workspace, thing: walkthrough });
			const read = withTicks(held, "read")!;
			const { rows } = await until(
				read.slides,
				({ rows }) => rows.length === 2 && rows.every(({ speech }) => speech.kind !== "waiting"),
				within("both slides said", ctx),
			);
			assert.deepEqual(rows[1]!.code, { path: "lock.ts", first: 3, text: "takeLock();\nread();" });
			assert.equal(read.finished.value, true);
			const speech = rows[1]!.speech;
			assert.deepEqual(speech.kind === "ready" && speech.starts, [[0, 0.25, 0.5, 0.75, 1]]);
			const { mp3 } = await read.clip({ slide: rows[1]!.slide }, ctx);
			assert.ok(mp3.length > 1_000);
		},
		context,
		{ principal: await owner(t, context) },
	);
});

it("tells the agent what is wrong with a slide, and keeps nothing of the call", async () => {
	const refused = async (slide: string) =>
		script(
			`try { await w.make({ name: "x", slides: [${slide}] }); return "made"; } catch (error) { return error.message; }`,
		);
	assert.match(
		await refused(`{ title: "A", body: "\`\`\`mermaid\\ngraph TB\\n a -->\\n\`\`\`", narration: "See." }`),
		/Mermaid diagram can't be drawn: Parse error on line 2/,
	);
	for (const block of ["```flowchart LR\\n a --> b\\n```", "```\\nsequenceDiagram\\n A->>B: hi\\n```"])
		assert.match(
			await refused(`{ title: "A", body: "${block}", narration: "See." }`),
			/start the block with ```mermaid/,
		);
	assert.match(await refused(`{ title: "A", body: "\`\`\`graphql\\n{ a }\\n\`\`\`", narration: "See." }`), /made$/);
	assert.match(await refused(`{ title: "A", narration: "…" }`), /its narration has no words that the voice can say/);
	assert.match(
		await refused(`{ title: "A", code: { path: "/no/such/file" }, narration: "See." }`),
		/no.such.file can't be read/,
	);
});

it("says the words of a link that points at nothing, and tells the agent", async () => {
	const { lost, narration } = answerOf(
		await script(`
			const { walkthrough, lost } = await w.make({ name: "x", slides: [{ title: "A lock", narration: "See [this](#3) and [that](#the-queue), but [a lock](#lock)." }] });
			return { lost, narration: (await w.read({ walkthrough })).slides[0].narration };`),
	);
	assert.match(lost[0], /points at lines #3, but the slide has no `code`/);
	assert.match(lost[1], /points at #the-queue, but the slide shows no such words/);
	assert.equal(narration, "See this and that, but [a lock](#lock).");
});

it("goes on after a slide it can't say, and says it again when asked", async () => {
	const { walkthrough, sounds } = answerOf(
		await script(`
			const { walkthrough } = await w.make({ name: "x", slides: [{ title: "A", narration: "${UNSAYABLE}" }, { title: "B", narration: "Fine." }] });
			let slides;
			do ({ slides } = await w.read({ walkthrough })); while (slides.some(({ sound }) => sound === "waiting"));
			return { walkthrough, sounds: slides.map(({ sound }) => sound) };`),
	);
	assert.deepEqual(sounds, ["failed", "ready"]);
	const again = answerOf(
		await script(`
			const walkthrough = "${walkthrough}";
			const before = (await w.read({ walkthrough })).slides;
			await w.revise({ walkthrough, slide: before[0].slide, narration: "Now it can." });
			await w.arrange({ walkthrough, order: [before[1].slide, before[0].slide] });
			let slides;
			do ({ slides } = await w.read({ walkthrough })); while (slides.some(({ sound }) => sound === "waiting"));
			return { slides: slides.map(({ title, sound, seconds }) => [title, sound, seconds]) };`),
	);
	assert.deepEqual(again.slides, [
		["B", "ready", 0],
		["A", "ready", 1],
	]);
});
