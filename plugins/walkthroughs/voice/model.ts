// The voice's model on this Pi: Kokoro-82M (Apache-2.0) as the ONNX community converted it, with the length of every
// phoneme among its answers. Downloaded once, checked against what it was when this plugin was written, and kept in
// the Pi's cache folder.
import { createHash } from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdir, rename, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";

const REVISION = "dd4401a9add81ac692d20e240d22ec9dda82cc29";
const SOURCE = `https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX-timestamped/resolve/${REVISION}`;

interface ModelFile {
	/** Its name in the model's folder, and where it comes from. */
	readonly name: string;
	readonly path: string;
	readonly bytes: number;
	readonly sha256: string;
}

const FILES: readonly ModelFile[] = [
	{
		name: "model.onnx",
		path: "onnx/model_quantized.onnx",
		bytes: 92_361_055,
		sha256: "c0c02b3299fd97c34ea92a98e6d41eaa1a739c8f77bf685aac34bd7b34c1132c",
	},
	{
		name: "af_heart.bin",
		path: "voices/af_heart.bin",
		bytes: 522_240,
		sha256: "d583ccff3cdca2f7fae535cb998ac07e9fcb90f09737b9a41fa2734ec44a8f0b",
	},
	{
		name: "af_bella.bin",
		path: "voices/af_bella.bin",
		bytes: 522_240,
		sha256: "f69d836209b78eb8c66e75e3cda491e26ea838a3674257e9d4e5703cbaf55c8b",
	},
	{
		name: "af_sarah.bin",
		path: "voices/af_sarah.bin",
		bytes: 522_240,
		sha256: "4409fbc125afabacc615d94db5398d847006a737b0247d6892b7a9a0007a2f0a",
	},
	{
		name: "am_michael.bin",
		path: "voices/am_michael.bin",
		bytes: 522_240,
		sha256: "1d1f21dd8da39c30705cd4c75d039d265e9bc4a2a93ed09bc9e1b1225eb95ba1",
	},
	{
		name: "am_fenrir.bin",
		path: "voices/am_fenrir.bin",
		bytes: 522_240,
		sha256: "c27989f741f7ee34d273a39d8a595cc0837d35f5ced9a29b7cc162614616df43",
	},
	{
		name: "am_puck.bin",
		path: "voices/am_puck.bin",
		bytes: 522_240,
		sha256: "fcf73c989033e9233e0b98713eca600c8c74dcc1614b37009d5450ff4a2274a0",
	},
];

export type Progress = (loaded: number, total: number) => void;

/** Puts what is missing of the model into `folder`. */
export async function getModel(folder: string, progress: Progress, signal: AbortSignal): Promise<void> {
	await mkdir(folder, { recursive: true });
	const missing: ModelFile[] = [];
	for (const file of FILES) if (!(await isThere(folder, file))) missing.push(file);
	const total = missing.reduce((sum, { bytes }) => sum + bytes, 0);
	let loaded = 0;
	for (const file of missing) {
		const arrived = (count: number) => {
			loaded += count;
			progress(loaded, total);
		};
		await download(file, folder, arrived, signal);
	}
}

async function isThere(folder: string, { name, bytes }: ModelFile): Promise<boolean> {
	try {
		return (await stat(join(folder, name))).size === bytes;
	} catch {
		return false;
	}
}

/** Written beside its place and moved there once checked: a file under its own name is whole. */
async function download(
	{ name, path, sha256 }: ModelFile,
	folder: string,
	arrived: (bytes: number) => void,
	signal: AbortSignal,
): Promise<void> {
	const response = await fetch(`${SOURCE}/${path}`, { signal });
	if (!response.ok || response.body === null) throw new Error(`${path}: the server answered ${response.status}`);
	const hash = createHash("sha256");
	const part = join(folder, `${name}.part`);
	try {
		await pipeline(
			response.body,
			new Transform({
				transform(chunk: Buffer, _encoding, done) {
					hash.update(chunk);
					arrived(chunk.length);
					done(null, chunk);
				},
			}),
			createWriteStream(part),
			{ signal },
		);
		if (hash.digest("hex") !== sha256) throw new Error(`${path}: it is not the file it should be`);
		await rename(part, join(folder, name));
	} finally {
		await rm(part, { force: true });
	}
}
