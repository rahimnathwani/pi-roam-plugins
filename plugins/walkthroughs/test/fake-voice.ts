// The plugin with a stand-in for its voice: a hum in place of speech, a word every quarter of a second, and no model to
// download. What is Pi's, the store's and the narrator's is real, and so is the process.
import { cp, mkdtemp, readdir, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const WORD_SECONDS = 0.25;
/** A narration with this word can't be said. */
export const UNSAYABLE = "xyzzy";
/** A narration with this word can't be said the first time. */
export const SAID_LATER = "plugh";
/** A narration with this word is said forever. */
export const ENDLESS = "plover";

const PROGRAM = `
import { mp3Of } from "./mp3.ts";
import { SAMPLE_RATE, wordsIn } from "./protocol.ts";
let tried = false;
process.on("message", async ({ id, paragraphs }) => {
	if (paragraphs.some(({ text }) => text.includes("${UNSAYABLE}"))) return process.send({ id, kind: "failed", error: "it is no word" });
	if (!tried && paragraphs.some(({ text }) => text.includes("${SAID_LATER}"))) {
		tried = true;
		return process.send({ id, kind: "failed", error: "not yet" });
	}
	if (paragraphs.some(({ text }) => text.includes("${ENDLESS}"))) return;
	let words = 0;
	const starts = paragraphs.map(({ text }) => wordsIn(text).map(() => words++ * ${WORD_SECONDS}));
	const seconds = words * ${WORD_SECONDS};
	const hum = Float32Array.from({ length: seconds * SAMPLE_RATE }, (_, at) => Math.sin(at / 20) / 10);
	process.send({ id, kind: "spoken", speech: { mp3: await mp3Of(hum), seconds, starts } });
});
process.on("disconnect", () => process.exit());
`;

/** A model that doesn't come while there is a file of this name beside its folder. */
export const OFFLINE = "offline";
const MODEL = `
import { existsSync } from "node:fs";
import { join } from "node:path";
export async function getModel(folder) {
	if (existsSync(join(folder, "../${OFFLINE}"))) throw new Error("no network");
}
`;

/** A copy of the plugin's folder with that voice in it. */
export async function pluginWithFakeVoice(): Promise<string> {
	const root = fileURLToPath(new URL("../", import.meta.url));
	const plugin = await mkdtemp(join(tmpdir(), "walkthroughs-plugin-"));
	for (const name of await readdir(root))
		if (/\.(ts|tsx|css|json|md)$/.test(name) || name === "voice")
			await cp(join(root, name), join(plugin, name), { recursive: true });
	// The packages are installed at the repository's top, once for all its plugins. Pi builds only what is in a plugin's
	// own folder, so what goes into the build is copied; Pi's packages are its host's.
	const [installed, own] = [join(root, "../../node_modules"), join(plugin, "node_modules")];
	await cp(join(installed, "pele"), join(own, "pele"), { recursive: true });
	for (const name of ["@earendil-works", "@swc", "wasm-media-encoders"])
		await symlink(join(installed, name), join(own, name));
	await writeFile(join(plugin, "voice/program.ts"), PROGRAM);
	await writeFile(join(plugin, "voice/model.ts"), MODEL);
	return plugin;
}
