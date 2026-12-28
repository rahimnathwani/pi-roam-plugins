// The voice's process when it goes wrong: whatever happens to it, the one who waits hears of it, and the next narration
// is said.
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, afterEach, before, it } from "node:test";
import { VoiceProcess } from "../voice/process.ts";

const PROGRAM = `
process.on("message", ({ id, voice }) => {
	if (voice === "crash") { console.error("out of memory"); process.exit(3); }
	if (voice === "answer") process.send({ id, kind: "spoken", speech: { mp3: new Uint8Array(1), seconds: 1, starts: [] } });
});
process.on("disconnect", () => process.exit());
`;

let folder: string;
let program: string;
let voice: VoiceProcess;
before(async () => {
	folder = await mkdtemp(join(tmpdir(), "walkthroughs-process-"));
	program = join(folder, "program.mjs");
	await writeFile(program, PROGRAM);
});
after(() => rm(folder, { recursive: true, force: true }));
afterEach(() => voice.stop());

const never = new AbortController().signal;
const speak = (as: "answer" | "crash" | "hang", signal = never) =>
	voice.speak({ folder, voice: as, paragraphs: [] }, signal);

it("tells why its process ended, and starts another", async () => {
	voice = new VoiceProcess(program);
	await assert.rejects(speak("crash"), /the voice ended \(3\) out of memory/);
	assert.equal((await speak("answer")).seconds, 1);
});

it("gives up a narration that takes too long", async () => {
	voice = new VoiceProcess(program, 300);
	await assert.rejects(speak("hang"), { name: "TimeoutError" });
	assert.equal((await speak("answer")).seconds, 1);
});

it("stops when it is told to", async () => {
	voice = new VoiceProcess(program);
	const stop = new AbortController();
	const said = speak("hang", stop.signal);
	stop.abort();
	await assert.rejects(said, { name: "AbortError" });
	await assert.rejects(speak("answer", stop.signal), { name: "AbortError" });
});
