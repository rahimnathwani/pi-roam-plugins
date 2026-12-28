// The slides' sound as files in the Pi's cache folder, one folder per walkthrough: it can all be made again.
import { mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { ClipId, WalkthroughId } from "./contract.ts";

export class Clips {
	readonly #folder: string;

	constructor(folder: string) {
		this.#folder = folder;
	}

	async write(walkthrough: WalkthroughId, clip: ClipId, mp3: Uint8Array): Promise<void> {
		const path = this.#path(walkthrough, clip);
		await mkdir(join(this.#folder, walkthrough), { recursive: true });
		await writeFile(`${path}.part`, mp3);
		await rename(`${path}.part`, path);
	}

	/** `undefined` when it is gone, as after the cache was emptied. */
	async read(walkthrough: WalkthroughId, clip: ClipId): Promise<Uint8Array | undefined> {
		try {
			return await readFile(this.#path(walkthrough, clip));
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
			throw error;
		}
	}

	async walkthroughs(): Promise<WalkthroughId[]> {
		return (await listed(this.#folder)) as WalkthroughId[];
	}

	/** Removes a walkthrough's sound but for `kept`. */
	async keepOnly(walkthrough: WalkthroughId, kept: ReadonlySet<ClipId>): Promise<void> {
		const folder = join(this.#folder, walkthrough);
		if (kept.size === 0) return rm(folder, { recursive: true, force: true });
		const names = new Set([...kept].map((clip) => `${clip}.mp3`));
		for (const name of await listed(folder)) if (!names.has(name)) await rm(join(folder, name), { force: true });
	}

	#path(walkthrough: WalkthroughId, clip: ClipId): string {
		return join(this.#folder, walkthrough, `${clip}.mp3`);
	}
}

async function listed(folder: string): Promise<string[]> {
	try {
		return await readdir(folder);
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
		throw error;
	}
}
