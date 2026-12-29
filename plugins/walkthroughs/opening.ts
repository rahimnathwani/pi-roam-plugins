// A walkthrough that begins before its writer does. An agent reads for minutes before it has something to show, so when
// a person asks for a walkthrough, the session's worker makes it at once: a title card from the person's own words, then
// half a minute of opening that a second, short request to the same model writes, while the agent reads.
//
// - It hooks into the requests to the model, which is the first moment a plugin learns of a message.
// - The agent is told of it beside the person's message, with all it needs to write the rest (`startedNote`), and before
//   each step how long the person has left to watch. What it is told is in the requests only, not in the conversation.
// - A run that ends finishes the walkthrough, so nobody waits for slides that don't come.
import {
	BACKGROUND_CONTEXT,
	type Context,
	type Ctx,
	contribute,
	type FacetHost,
	type PersonId,
	type PiRoamPrincipal,
	reportError,
	until,
} from "@earendil-works/pi-roam/v1";
import {
	type ConversationId,
	clampThinkingLevel,
	defineExtension,
	GenerationTask,
	type HookApi,
	hook,
	type Message,
	recordUsage,
	type UserMessage,
	WorkerRuntime,
} from "@earendil-works/pi-roam/v1/worker";
import {
	getThingWith,
	HarnessPlugins,
	makeAsAgents,
	type OpenHarness,
	SessionHarness,
	Shows,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { type Asked, askedFor } from "./asking.ts";
import { type SlideText, type WalkthroughId, WalkthroughKind } from "./contract.ts";
import { thinkingLess } from "./effort.ts";
import { startedNote } from "./guide.ts";
import { secondsOf } from "./narration.ts";
import { OpeningReader, openingPrompt } from "./opening-script.ts";
import { walkthroughsPlugin } from "./plugin.ts";
import { Starts, serveStarted } from "./started.ts";

/** How long the agent's first step waits for a model that hasn't said yet whether a walkthrough was asked for. */
const JUDGE_MS = 5_000;
/** A model that hasn't written the opening by then is too slow for it. */
const OPENING_MS = 40_000;
/** How much of the conversation before the request the opening's writer gets, in characters. */
const BEFORE_MAX = 4_000;
/** From the first slide to its sound, about. */
const SOUND_SECONDS = 2;

export function serveOpenings(host: FacetHost<PiRoamPrincipal>): void {
	serveStarted(host);
	contribute(host, walkthroughsPlugin.id("openings"), (self) => {
		const harness = self.registry(SessionHarness);
		const runtime = self.registry(WorkerRuntime);
		const openings = new Map<string, Opening>();
		const latest = new Map<ConversationId, Opening>();
		const start = (asked: Asked, messages: readonly Message[], at: number, api: HookApi, context: Context) => {
			const open = harness.value;
			if (open?.objects === undefined) return undefined;
			const run = <T>(work: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>) =>
				runtime.value.host.root(work, BACKGROUND_CONTEXT);
			// Cast: the harness wrote the block, with the id of a person of this Pi.
			const person = PERSON.exec(textsOf(messages[at]!)[0]!)![1] as PersonId;
			const opening = new Opening(open, run, api.conversationId, person);
			opening.write(asked, messages.slice(0, at + 1), api, context);
			return opening;
		};
		self.contribute(HarnessPlugins, [
			defineExtension({
				name: walkthroughsPlugin.id("openings"),
				hooks: [
					hook(GenerationTask, {
						beforeRequest: async ({ messages }, api, context) => {
							const at = messages.findLastIndex(saidByPerson);
							const message = messages[at] as UserMessage | undefined;
							if (message === undefined) return undefined;
							const key = `${api.conversationId}:${message.timestamp}`;
							// Only the first request after a message: an older one was asked before this worker started.
							if (!openings.has(key) && at === messages.length - 1) {
								const asked = askedFor(wordsOf(message));
								const opening = asked && start(asked, messages, at, api, context);
								if (opening !== undefined) {
									openings.set(key, opening);
									latest.set(api.conversationId, opening);
								}
							}
							return await told(messages, api.conversationId, openings);
						},
						// Nobody should sit in silence while the agent thinks; ahead of them, it thinks as it is set to.
						beforeProviderRequest: ({ model, payload }, api) => {
							const less = latest.get(api.conversationId)?.hurried ? thinkingLess(model, payload) : undefined;
							return less && { payload: less };
						},
						onRunEnd: ({ kind }, api) => {
							const opening = latest.get(api.conversationId);
							latest.delete(api.conversationId);
							if (kind === "unanswered") opening?.stop();
							void opening?.finish();
						},
					}),
				],
			}),
		]);
	});
}

/** The messages with what the agent is told of the walkthroughs that were started for them. */
async function told(
	messages: readonly Message[],
	conversation: ConversationId,
	openings: ReadonlyMap<string, Opening>,
): Promise<{ readonly messages: readonly Message[] } | undefined> {
	const all: Message[] = [];
	let left: string | undefined;
	for (const message of messages) {
		const opening = message.role === "user" ? openings.get(`${conversation}:${message.timestamp}`) : undefined;
		const walkthrough = await opening?.started;
		if (walkthrough === undefined) {
			all.push(message);
			continue;
		}
		const content = (message as UserMessage).content;
		const parts = typeof content === "string" ? [{ type: "text" as const, text: content }] : content;
		// The same each time, so the provider's cache holds.
		all.push({ ...(message as UserMessage), content: [...parts, { type: "text", text: startedNote(walkthrough) }] });
		left = await opening!.left();
	}
	if (all.every((message, at) => message === messages[at])) return undefined;
	// As the last message, where it changes nothing of what a cache keeps.
	if (left !== undefined) all.push({ role: "user", content: left, timestamp: Date.now() });
	return { messages: all };
}

type Run = <T>(work: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>) => Promise<T>;

/** One walkthrough that was started for a message. */
class Opening {
	/** The walkthrough; `undefined` when none was asked for or none could be made. */
	readonly started: Promise<WalkthroughId | undefined>;
	readonly #start = Promise.withResolvers<WalkthroughId | undefined>();
	readonly #harness: OpenHarness;
	readonly #run: Run;
	readonly #conversation: ConversationId;
	readonly #person: PersonId;
	readonly #stop = new AbortController();
	#written = Promise.resolve();
	#walkthrough: WalkthroughId | undefined;
	#began = 0;
	#hurried = false;
	#over = false;
	/** How many of its slides are the opening's. */
	#own = 0;

	constructor(harness: OpenHarness, run: Run, conversation: ConversationId, person: PersonId) {
		this.#person = person;
		this.#harness = harness;
		this.#run = run;
		this.#conversation = conversation;
		this.started = this.#start.promise;
	}

	/** Makes the walkthrough and writes its opening, while the agent goes on. */
	write(asked: Asked, messages: readonly Message[], api: HookApi, context: Context): void {
		this.#written = this.#write(asked, messages, api, context);
	}

	/** Never rejects: the agent answers with or without an opening. */
	async #write(asked: Asked, messages: readonly Message[], api: HookApi, context: Context): Promise<void> {
		// The agent goes on without one then, so none may come later.
		const late = setTimeout(() => this.stop(), JUDGE_MS);
		try {
			const topic = asked.kind === "topic" ? asked.topic : undefined;
			if (topic !== undefined) {
				clearTimeout(late);
				await this.#add([titleCard(topic)]);
			}
			const reader = new OpeningReader();
			for await (const piece of this.#ask(openingPrompt(topic), messages, api, context)) {
				const slides = reader.take(piece);
				if (reader.declined) return;
				if (reader.declined === false) clearTimeout(late);
				await this.#add(slides);
			}
			await this.#add(reader.end());
		} catch (error) {
			if (!this.#stop.signal.aborted) reportError("walkthroughs: writing an opening", error, BACKGROUND_CONTEXT);
		} finally {
			clearTimeout(late);
			this.#start.resolve(this.#walkthrough);
		}
	}

	/** What the model writes, as it comes, thinking as little as it can. */
	async *#ask(prompt: string, messages: readonly Message[], api: HookApi, context: Context): AsyncGenerator<string> {
		const { model: ref } = await api.agent(context);
		const model = ref && api.models.getModel(ref.provider, ref.modelId);
		if (model === undefined) return;
		const thinking = clampThinkingLevel(model, "off");
		const now = Date.now();
		const stream = api.models.streamSimple(
			model,
			// Cast: a list of messages is the whole context; its type is marked so that nobody mistakes another for it.
			{
				messages: [
					{ role: "system", content: prompt, timestamp: now },
					{ role: "user", content: conversationOf(messages), timestamp: now },
				],
			} as unknown as Parameters<typeof api.models.streamSimple>[1],
			{
				...(thinking === "off" ? {} : { reasoning: thinking }),
				signal: AbortSignal.any([this.#stop.signal, AbortSignal.timeout(OPENING_MS)]),
			},
		);
		for await (const event of stream) if (event.type === "text_delta") yield event.delta;
		const { usage, provider, model: used, stopReason, errorMessage } = await stream.result();
		await this.#harness.durable.commit(
			(tx) => recordUsage(tx, this.#conversation, "models", `${provider}/${used}`, usage),
			BACKGROUND_CONTEXT,
		);
		if (stopReason === "error") throw new Error(errorMessage ?? "the model failed");
	}

	/** Adds `slides`, the first ones by making the walkthrough, and shows it. */
	async #add(slides: readonly SlideText[]): Promise<void> {
		if (slides.length === 0 || this.#stop.signal.aborted) return;
		const { objects } = this.#harness;
		if (objects === undefined) throw new Error("the session's objects are gone");
		await this.#run(async (ctx) => {
			if (this.#walkthrough === undefined) {
				const input = { slides: [...slides] };
				const name = slides[0]!.title;
				this.#walkthrough = await makeAsAgents(objects.here, undefined, WalkthroughKind, { name, input }, ctx);
				this.#began = Date.now();
				this.#start.resolve(this.#walkthrough);
				await (await ctx.get(Starts, {})).started({ walkthrough: this.#walkthrough, person: this.#person }, ctx);
				await (await ctx.get(Shows, {})).show({ thing: this.#walkthrough }, ctx);
			} else {
				const write = await getThingWith(WalkthroughKind, this.#walkthrough, "write", ctx);
				// The agent may have added slides by now: the opening stays before them.
				const { rows } = await until(write.slides, () => true, ctx);
				const after = rows[this.#own - 1]?.slide;
				await write.add({ slides: [...slides], ...(after === undefined ? {} : { after }) }, ctx);
			}
			this.#own += slides.length;
		});
	}

	/** Whether the person was about to run out of slides when the agent's step began. */
	get hurried(): boolean {
		return this.#hurried;
	}

	/** What the agent has to know before its next step; nothing once it has finished the walkthrough. */
	async left(): Promise<string | undefined> {
		this.#hurried = false;
		const walkthrough = this.#walkthrough;
		if (walkthrough === undefined || this.#over) return undefined;
		const read = this.#run(async (ctx) => {
			const held = await getThingWith(WalkthroughKind, walkthrough, "read", ctx);
			return { slides: (await until(held.slides, () => true, ctx)).rows, finished: held.finished.value };
		});
		// Someone may have deleted it, which is no reason for the agent to stop.
		const { slides, finished } = await read.catch(() => ({ slides: [], finished: true }));
		if (finished) return undefined;
		const written = slides.reduce((sum, { narration }) => sum + secondsOf(narration), 0);
		const watched = (Date.now() - this.#began) / 1_000 - SOUND_SECONDS;
		const left = Math.round(written - watched);
		this.#hurried = left < HURRY_SECONDS;
		return clockNote(left, slides.length - this.#own);
	}

	/** Leaves the opening as far as it is written. */
	stop(): void {
		this.#stop.abort();
	}

	/** The agent adds nothing more: once the opening is written, neither does anyone else. */
	async finish(): Promise<void> {
		this.#over = true;
		await this.#written;
		const walkthrough = this.#walkthrough;
		if (walkthrough === undefined) return;
		try {
			await this.#run(async (ctx) => {
				const write = await getThingWith(WalkthroughKind, walkthrough, "write", ctx);
				await write.setFinished({ finished: true }, ctx);
			});
		} catch (error) {
			reportError("walkthroughs: finishing a walkthrough", error, BACKGROUND_CONTEXT);
		}
	}
}

/** Below this many seconds left, the next step has to add slides. */
const HURRY_SECONDS = 25;

function clockNote(left: number, own: number): string {
	const time =
		left > 0 ? `About ${left} seconds are left to watch.` : "The person has seen everything and is waiting.";
	const slides = own === 0 ? "You have added no slides yet." : `You have added ${own}.`;
	const next =
		left < HURRY_SECONDS
			? "Add slides in this step, from what you know now; read on in the same script, after that."
			: "Read what the next slides need, and add them in the same step or the next.";
	return `<walkthrough-clock>${time} ${slides} ${next} When everything is explained, finish it.</walkthrough-clock>`;
}

const titleCard = (topic: string): SlideText => ({ title: topic, body: "", code: null, narration: `${topic}.` });

/** The block that the harness puts before what a person said. */
const PERSON = /^<sender kind="person" person="([^"]+)"/;

function saidByPerson(message: Message): boolean {
	return message.role === "user" && PERSON.test(textsOf(message)[0] ?? "");
}

function textsOf({ content }: Message): string[] {
	if (typeof content === "string") return [content];
	return content.flatMap((part) => (part.type === "text" ? [part.text] : []));
}

/** What the person said, without the block before it. */
const wordsOf = (message: UserMessage) => textsOf(message).slice(1).join("\n").trim();

/** The end of the conversation as a text: who said what, without tools and thoughts. */
function conversationOf(messages: readonly Message[]): string {
	const said = messages.flatMap((message) => {
		const person = saidByPerson(message);
		if (!person && message.role !== "assistant") return [];
		const words = person ? wordsOf(message as UserMessage) : textsOf(message).join("\n").trim();
		return words === "" ? [] : [`${person ? "Viewer" : "Colleague"}: ${words}`];
	});
	const last = said.pop() ?? "";
	return `${said.join("\n\n").slice(-BEFORE_MAX)}\n\nThe last message:\n${last}`.trim();
}
