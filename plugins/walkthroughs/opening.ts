// A walkthrough that begins before its writer does. An agent reads for minutes before it has something to show, so when
// a person asks for a walkthrough, the session's worker makes it at once: a title card from the person's own words, then
// half a minute of opening that a second, short request to the same model writes, while the agent reads. When the agent
// has nothing to show by the end of it, another such request goes on.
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
	type Api,
	type ConversationId,
	clampThinkingLevel,
	defineExtension,
	GenerationTask,
	type HookApi,
	hook,
	type Message,
	type Model,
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
import { type Slide, type SlideText, type WalkthroughId, WalkthroughKind } from "./contract.ts";
import { delay } from "./delay.ts";
import { thinkingLess } from "./effort.ts";
import { firstAnswer } from "./first-answer.ts";
import { startedNote } from "./guide.ts";
import { secondsOf } from "./narration.ts";
import { morePrompt, OpeningReader, openingPrompt, saidOn } from "./opening-script.ts";
import { walkthroughsPlugin } from "./plugin.ts";
import { Starts, serveStarted } from "./started.ts";

/** How long the agent's first step waits for a model that hasn't said yet whether a walkthrough was asked for. */
const JUDGE_MS = 5_000;
/** A model that hasn't written its slides by then is too slow for it. */
const WRITING_MS = 40_000;
/** How long a request waits for its first word before it is sent a second time. */
const PATIENCE_MS = 1_500;
/** With so many seconds left to watch and nothing from the agent, the opening goes on: what writing and saying take. */
const MORE_SECONDS = 15;
/** How often it does: two slides each time. */
const MORE_MAX = 4;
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

/** What the quick requests write: the opening, which stands before the agent's slides, or company until those come. */
type Part = "opening" | "company";

/** The session's model, and what asks it. */
interface Writer {
	readonly models: HookApi["models"];
	readonly model: Model<Api>;
}

async function writerOf({ models, agent }: HookApi, context: Context): Promise<Writer | undefined> {
	const { model: ref } = await agent(context);
	const model = ref && models.getModel(ref.provider, ref.modelId);
	return model && { models, model };
}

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
	readonly #ended = new AbortController();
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
			// First: the hook's own calls end with the agent's step, and company is written after that.
			const writer = await writerOf(api, context);
			if (writer === undefined) return;
			const topic = asked.kind === "topic" ? asked.topic : undefined;
			if (topic !== undefined) {
				clearTimeout(late);
				await this.#add([titleCard(topic)], "opening");
			}
			const ask = (prompt: string) => (signal: AbortSignal) => this.#ask(prompt, messages, writer, signal);
			await this.#read(ask(openingPrompt(topic)), "opening", () => clearTimeout(late));
			for (let times = 0; times < MORE_MAX && (await this.#isShort()); times++)
				await this.#read(ask(morePrompt((await this.#seen()).slides)), "company", () => {});
		} catch (error) {
			if (!this.#stop.signal.aborted) reportError("walkthroughs: writing an opening", error, BACKGROUND_CONTEXT);
		} finally {
			clearTimeout(late);
			this.#start.resolve(this.#walkthrough);
		}
	}

	/** Adds the slides that `ask` gives, as they come; `begun` once it is known to write some. */
	async #read(ask: (signal: AbortSignal) => AsyncIterable<string>, part: Part, begun: () => void): Promise<void> {
		const reader = new OpeningReader();
		const signal = AbortSignal.any([this.#stop.signal, AbortSignal.timeout(WRITING_MS)]);
		for await (const piece of firstAnswer(ask, PATIENCE_MS, signal)) {
			const slides = reader.take(piece);
			if (reader.declined) return;
			if (reader.declined === false) begun();
			if (!(await this.#add(slides, part))) return;
		}
		await this.#add(reader.end(), part);
	}

	/** Waits until the person has nearly seen everything; answers whether the agent still has nothing to show then. */
	async #isShort(): Promise<boolean> {
		for (;;) {
			const { slides, finished, left } = await this.#seen();
			if (finished || this.#over || this.#stop.signal.aborted || slides.length > this.#own) return false;
			if (left <= MORE_SECONDS) return true;
			await delay((left - MORE_SECONDS) * 1_000, AbortSignal.any([this.#stop.signal, this.#ended.signal]));
		}
	}

	/** What the model writes, as it comes, thinking as little as it can. */
	async *#ask(
		prompt: string,
		messages: readonly Message[],
		{ models, model }: Writer,
		signal: AbortSignal,
	): AsyncGenerator<string> {
		const thinking = clampThinkingLevel(model, "off");
		const now = Date.now();
		const stream = models.streamSimple(
			model,
			// Cast: a list of messages is the whole context; its type is marked so that nobody mistakes another for it.
			{
				messages: [
					{ role: "system", content: prompt, timestamp: now },
					{ role: "user", content: conversationOf(messages), timestamp: now },
				],
			} as unknown as Parameters<typeof models.streamSimple>[1],
			{
				...(thinking === "off" ? {} : { reasoning: thinking }),
				signal,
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

	/** Adds `slides`, the first ones by making the walkthrough, and shows it; answers whether more of them are wanted. */
	async #add(slides: readonly SlideText[], part: Part): Promise<boolean> {
		if (this.#stop.signal.aborted) return false;
		if (slides.length === 0) return true;
		const { objects } = this.#harness;
		if (objects === undefined) throw new Error("the session's objects are gone");
		return await this.#run(async (ctx) => {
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
				if (part === "company" && rows.length > this.#own) return false;
				const after = rows[this.#own - 1]?.slide;
				await write.add({ slides: [...slides], ...(after === undefined ? {} : { after }) }, ctx);
			}
			this.#own += slides.length;
			return true;
		});
	}

	/** Whether the person was about to run out of slides when the agent's step began. */
	get hurried(): boolean {
		return this.#hurried;
	}

	/** What the agent has to know before its next step; nothing once it has finished the walkthrough. */
	async left(): Promise<string | undefined> {
		this.#hurried = false;
		if (this.#over) return undefined;
		const { slides, finished, left } = await this.#seen();
		if (finished) return undefined;
		this.#hurried = left < HURRY_SECONDS;
		return clockNote(left, slides, this.#own);
	}

	/** What there is to watch, and about how many seconds of it the person has left. */
	async #seen(): Promise<{ readonly slides: readonly Slide[]; readonly finished: boolean; readonly left: number }> {
		const walkthrough = this.#walkthrough;
		// Someone may have deleted it, which is no reason for the agent to stop.
		const gone = { slides: [], finished: true, left: 0 };
		if (walkthrough === undefined) return gone;
		const read = this.#run(async (ctx) => {
			const held = await getThingWith(WalkthroughKind, walkthrough, "read", ctx);
			return { slides: (await until(held.slides, () => true, ctx)).rows, finished: held.finished.value };
		});
		const { slides, finished } = await read.catch(() => gone);
		const written = slides.reduce((sum, { narration }) => sum + secondsOf(narration), 0);
		const watched = (Date.now() - this.#began) / 1_000 - SOUND_SECONDS;
		return { slides, finished, left: Math.round(written - watched) };
	}

	/** Leaves the opening as far as it is written. */
	stop(): void {
		this.#stop.abort();
	}

	/** The agent adds nothing more: once the opening is written, neither does anyone else. */
	async finish(): Promise<void> {
		this.#over = true;
		this.#ended.abort();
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

/** `opening` is how many of `slides` aren't the agent's. */
function clockNote(left: number, all: readonly Slide[], opening: number): string {
	const own = all.length - opening;
	const time =
		left > 0 ? `About ${left} seconds are left to watch.` : "The person has seen everything and is waiting.";
	const slides = own === 0 ? "You have added no slides yet." : `You have added ${own}.`;
	const next =
		left < HURRY_SECONDS
			? "Add one slide in this step, from what you know now; read on in the same script, after that."
			: "Read what the next slides need, and add them in the same step or the next.";
	const said = `Said so far, before your own slides:\n${saidOn(all.slice(0, opening))}`;
	const titles = all.slice(opening).map(({ title }) => `- ${title}`);
	const shown = own === 0 ? "" : `\nYour slides, which the next ones don't repeat:\n${titles.join("\n")}`;
	return `<walkthrough-clock>${time} ${slides} ${next} When everything is explained, finish it.\n${said}${shown}</walkthrough-clock>`;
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
