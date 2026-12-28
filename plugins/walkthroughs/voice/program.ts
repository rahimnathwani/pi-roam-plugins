// The voice's own process: Pi's server starts it with this file (`narrator.ts`) and sends it one slide's narration at a
// time. Apart from Pi because the model takes a second of the processor at a time, during which its process answers
// nobody, and half a gigabyte of memory, which goes back when the process ends.
import { constants, setPriority } from "node:os";
import { Kokoro } from "./kokoro.ts";
import type { SpeakReply, SpeakRequest } from "./protocol.ts";
import { speak } from "./speak.ts";

setPriority(constants.priority.PRIORITY_BELOW_NORMAL);

let kokoro: Promise<Kokoro> | undefined;

async function answer({ id, folder, voice, paragraphs }: SpeakRequest): Promise<SpeakReply> {
	try {
		return { id, kind: "spoken", speech: await speak(await loaded(folder), voice, paragraphs) };
	} catch (error) {
		return { id, kind: "failed", error: error instanceof Error ? error.message : String(error) };
	}
}

/** Once: but after a failure the next request tries again. */
function loaded(folder: string): Promise<Kokoro> {
	kokoro ??= Kokoro.load(folder).catch((error: unknown) => {
		kokoro = undefined;
		throw error;
	});
	return kokoro;
}

process.on("message", (request: SpeakRequest) => {
	void answer(request).then((reply) => process.send?.(reply));
});
// Pi's server is gone.
process.on("disconnect", () => process.exit());
