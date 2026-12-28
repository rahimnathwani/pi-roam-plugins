// The real voice (`npm run test:voice`): it downloads the model, 95 MB, unless KOKORO_FOLDER names a folder that has it.
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { VOICES } from "../contract.ts";
import { paragraphsOf } from "../narration.ts";
import { getModel } from "../voice/model.ts";
import { VoiceProcess } from "../voice/process.ts";
import { wordsIn } from "../voice/protocol.ts";

const kept = process.env.KOKORO_FOLDER;
const NARRATION =
	"The handler calls `takeLock` before it reads the row, so two workers can't both claim the job.\n\nIf `a == b` fails, it waits 5 ms and tries again.";

describe("Kokoro", { skip: process.env.KOKORO !== "1" }, () => {
	let folder: string;
	let voice: VoiceProcess;
	const signal = new AbortController().signal;
	before(async () => {
		folder = kept ?? (await mkdtemp(join(tmpdir(), "walkthroughs-kokoro-")));
		let last = 0;
		await getModel(
			folder,
			(loaded, total) => {
				assert.ok(loaded >= last && loaded <= total);
				last = loaded;
			},
			signal,
		);
		voice = new VoiceProcess(fileURLToPath(new URL("../voice/program.ts", import.meta.url)));
	});
	after(async () => {
		voice?.stop();
		if (kept === undefined) await rm(folder, { recursive: true, force: true });
	});

	it("is downloaded once", async () => {
		await getModel(folder, () => assert.fail("it was downloaded again"), signal);
	});

	for (const name of VOICES)
		it(`speaks as ${name}, and says when each word begins`, async () => {
			const paragraphs = paragraphsOf(NARRATION);
			const { mp3, seconds, starts } = await voice.speak({ folder, voice: name, paragraphs }, signal);
			assert.ok(seconds > 6 && seconds < 14, `${seconds} seconds`);
			assert.ok(mp3.length > seconds * 4_000);
			assert.deepEqual(
				starts.map(({ length }) => length),
				paragraphs.map(({ text }) => wordsIn(text).length),
			);
			const all = starts.flat();
			for (let at = 1; at < all.length; at++) {
				const gap = all[at]! - all[at - 1]!;
				assert.ok(gap >= 0 && gap < 1.6, `word ${at} comes ${gap} seconds after the one before`);
			}
			assert.ok(all.at(-1)! < seconds);
		});

	it("speaks again after its process was stopped", async () => {
		const paragraphs = paragraphsOf("Still here.");
		const cut = voice.speak({ folder, voice: "af_heart", paragraphs }, signal);
		voice.stop();
		await assert.rejects(cut, /the voice ended/);
		assert.ok((await voice.speak({ folder, voice: "af_heart", paragraphs }, signal)).seconds > 0.4);
	});
});
