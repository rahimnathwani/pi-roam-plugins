// The narrator on the server, one per Pi: gives every slide that waits for its sound one, the longest waiting first,
// one at a time. What waits is in the store, so nothing is lost when Pi stops.
//
// - The voice's model is downloaded when the first slide waits, not before.
// - A slide that was changed while it was being said keeps waiting: what was said is dropped.
// - A slide that can't be said is marked as failed and the next one follows.
import { join } from "node:path";
import { pluginFile } from "@earendil-works/chord/plugins";
import {
	type Ctx,
	type FacetHost,
	invalid,
	type PiRoamPrincipal,
	reportError,
	until,
	uuidv7,
} from "@earendil-works/pi-roam/v1";
import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { Clips } from "./clips.ts";
import type { ClipId, NarratorStatus, SlideId, WalkthroughId } from "./contract.ts";
import { messages } from "./messages.ts";
import { paragraphsOf } from "./narration.ts";
import { Narrator } from "./own.server.ts";
import { walkthroughsPlugin } from "./plugin.ts";
import { WalkthroughStore } from "./store.ts";
import { getModel } from "./voice/model.ts";
import { VoiceProcess } from "./voice/process.ts";

type Context = Ctx<PiRoamPrincipal>;

/** How long a failed download of the model waits for its next try, unless someone asks for it before. */
const DOWNLOAD_RETRY_MS = 5 * 60_000;
/** The progress of the download is told in steps of a hundredth. */
const PROGRESS_STEPS = 100;

export function serveNarrator(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(Narrator, (_params, self) => {
		const store = self.get(WalkthroughStore, {});
		const runtime = self.registry(ServerRuntime);
		const folder = join(runtime.value.cacheDir, walkthroughsPlugin.name);
		const model = join(folder, "voice");
		const clips = new Clips(join(folder, "clips"));
		const waiting = self.liveQuery(store.waiting.all, {}, { first: 1 });
		const status = self.writable<NarratorStatus>({ kind: "ready" });
		const voice = self.open(
			async () => new VoiceProcess(pluginFile("voice/program.ts")),
			(process) => process.stop(),
		);
		let retry = Promise.withResolvers<void>();

		const downloaded = async (ctx: Context): Promise<boolean> => {
			let step = 0;
			try {
				await getModel(
					model,
					(loaded, total) => {
						const now = Math.floor((loaded / total) * PROGRESS_STEPS);
						if (now === step) return;
						step = now;
						status.set({ kind: "loading", loaded, total });
					},
					signalOf(ctx),
				);
				status.set({ kind: "ready" });
				return true;
			} catch (error) {
				if (ctx.abortSignal?.aborted) throw error;
				reportError("walkthroughs: downloading the voice", error, ctx);
				status.set({ kind: "failed" });
				return false;
			}
		};

		const say = async (walkthrough: WalkthroughId, slide: SlideId, ctx: Context) => {
			const script = await store.script({ walkthrough, slide }, ctx);
			if (script === null) return;
			try {
				const paragraphs = paragraphsOf(script.narration).map(({ text, code }) => ({ text, code }));
				const { mp3, seconds, starts } = await voice.value.speak(
					{ folder: model, voice: script.voice, paragraphs },
					signalOf(ctx),
				);
				const clip = uuidv7() as ClipId;
				await clips.write(walkthrough, clip, mp3);
				const speech = { kind: "ready" as const, clip, seconds, starts: starts.map((words) => [...words]) };
				await store.spoken({ walkthrough, slide, script, speech }, ctx);
			} catch (error) {
				if (ctx.abortSignal?.aborted) throw error;
				reportError("walkthroughs: saying a slide", error, ctx);
				await store.spoken({ walkthrough, slide, script, speech: { kind: "failed" } }, ctx);
			}
			await tidy(walkthrough, ctx);
		};

		/** Removes the sound that no slide of `walkthrough` has any more. */
		const tidy = async (walkthrough: WalkthroughId, ctx: Context) => {
			const kept = (await store.clips({ walkthrough }, ctx)).map(({ clip }) => clip);
			await clips.keepOnly(walkthrough, new Set(kept));
		};

		self.onLive(async (ctx) => {
			for (const walkthrough of await clips.walkthroughs()) await tidy(walkthrough, ctx);
			while (!ctx.abortSignal?.aborted) {
				const [next] = (await until(waiting, ({ rows }) => rows.length > 0, ctx)).rows;
				retry = Promise.withResolvers();
				if (await downloaded(ctx)) await say(next!.walkthrough, next!.slide, ctx);
				else await Promise.race([retry.promise, pause(DOWNLOAD_RETRY_MS, ctx)]);
			}
		});

		return {
			status: self.derive([status], ([now]) => now),
			clip: async ({ walkthrough, slide }, ctx) => {
				const { speech } = await store.one({ walkthrough, slide }, ctx);
				if (speech.kind === "ready") {
					const mp3 = await clips.read(walkthrough, speech.clip);
					if (mp3 !== undefined) return { clip: speech.clip, mp3 };
					await store.lost({ walkthrough, slide, clip: speech.clip }, ctx);
				}
				throw invalid("args", `walkthroughs: slide ${slide} has no sound yet`, {
					message: messages.message("speechWaiting"),
				});
			},
			downloadAgain: async () => {
				retry.resolve();
				return null;
			},
			clear: async ({ walkthrough }) => {
				await clips.keepOnly(walkthrough, new Set());
				return null;
			},
		};
	});
}

function signalOf(ctx: Context): AbortSignal {
	return ctx.abortSignal ?? new AbortController().signal;
}

function pause(milliseconds: number, ctx: Context): Promise<void> {
	return new Promise((resolve) => {
		const end = () => {
			clearTimeout(timer);
			ctx.abortSignal?.removeEventListener("abort", end);
			resolve();
		};
		const timer = setTimeout(end, milliseconds);
		ctx.abortSignal?.addEventListener("abort", end);
	});
}
