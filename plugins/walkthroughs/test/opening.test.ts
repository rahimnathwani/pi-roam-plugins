// What starts a walkthrough before its writer does: the request in a message, the opening as a model writes it, the
// rule for pictures; and all of it together in a real session.
import assert from "node:assert/strict";
import { rm } from "node:fs/promises";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { Things } from "@earendil-works/pi-roam/v1/server";
import {
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
} from "@earendil-works/pi-roam/v1/testing";
import {
	type Api,
	fauxAssistantMessage,
	fauxText,
	fauxToolCall,
	type Message,
	type Model,
} from "@earendil-works/pi-roam/v1/worker";
import { askedFor } from "../asking.ts";
import type { SlideText, WalkthroughId } from "../contract.ts";
import { thinkingLess } from "../effort.ts";
import { laterParts } from "../later-parts.ts";
import { OpeningReader } from "../opening-script.ts";
import { checkPictures } from "../pictures.ts";
import { pluginWithFakeVoice } from "./fake-voice.ts";
import { COMPANY, DRAWN, OPENING } from "./sample.ts";

describe("a request", () => {
	for (const [message, topic] of [
		["Male a walkthrough of how pi roam widgets work", "How pi roam widgets work"],
		["make me a short walk-through on the job queue, please", "The job queue"],
		["Can you do a walkthrough about Node.js streams? I know the basics.", "Node.js streams"],
		["Another walkthrough explaining `takeLock`", undefined],
		["a walkthrough of this file", undefined],
		["Make a walkthrough of https://example.com/a", undefined],
		["Walk me through how Pi decides what to load. The source is here.", "How Pi decides what to load"],
		["Could you please walk us through the login code?", "The login code"],
		["I keep forgetting it. Give us another quick walkthrough of the job queue", "The job queue"],
		["I'd like you to make a walkthrough on TLS", "TLS"],
		["A walkthrough of TLS, please", "TLS"],
		["walk me through it", undefined],
		["Do you know what makes a walkthrough of code good? One sentence please.", undefined],
		["Was a walkthrough of the queue made?", undefined],
		["I watched a walkthrough of the queue", undefined],
		["When you're done, make a walkthrough of the queue", undefined],
		["The docs walk me through the login code", undefined],
		["Don't make a walkthrough of the queue", undefined],
		["If I ask for a walkthrough of the queue, use Michael", undefined],
	] as const)
		it(`${topic === undefined ? "may be one" : "is one"}: ${message}`, () => {
			assert.deepEqual(askedFor(message), topic === undefined ? { kind: "maybe" } : { kind: "topic", topic });
		});
	it("is not in a message that names none", () => {
		assert.equal(askedFor("Explain how the queue works, and walk the tree"), undefined);
	});
});

/** What `text` gives when it comes `size` characters at a time. */
function read(text: string, size = 7): SlideText[] {
	const reader = new OpeningReader();
	const slides: SlideText[] = [];
	for (let at = 0; at < text.length; at += size) slides.push(...reader.take(text.slice(at, at + size)));
	return [...slides, ...reader.end()];
}

describe("an opening", () => {
	it("gives each slide when the next begins", () => {
		const reader = new OpeningReader();
		const [first, second] = OPENING.split("---\n");
		assert.deepEqual(reader.take(first!), []);
		assert.deepEqual(
			reader.take("---\n").map(({ title }) => title),
			["You ask, and a small tool appears"],
		);
		assert.deepEqual(reader.take(second!), []);
		const [last] = reader.end();
		assert.equal(last?.title, "What to watch for");
		assert.match(last.body, /^```mermaid\nsequenceDiagram\n[\s\S]+```$/);
	});
	it("reads the same in any pieces", () => {
		for (const size of [1, 3, 1_000]) assert.deepEqual(read(OPENING, size), read(OPENING));
	});
	it("ends with its last slide, whatever line follows", () => {
		assert.deepEqual(read(`${OPENING}\n---`), read(OPENING));
	});
	it("keeps what works of a slide", () => {
		const slide = (diagram: string, say: string) =>
			read(`**TITLE:** One\nSHOW:\n\`\`\`mermaid\n${diagram}\n\`\`\`\n**SAY:** ${say}`)[0];
		assert.equal(slide("flowchart LR\n  a --> b", "To [see](#c).")?.narration, "To see.");
		assert.equal(slide("flowchart LR\n  a -->", "To [b](#b).")?.body, "");
		assert.equal(read("TITLE: One\nSHOW:")[0], undefined);
	});
	it("may show a drawing, or do without one that can't be drawn", () => {
		const slide = (body: string) => read(`TITLE: One\nSHOW:\n${body}\nSAY: The [water](#water).`)[0];
		assert.equal(slide(DRAWN.body)?.body, DRAWN.body);
		assert.deepEqual(slide("```svg\n<svg>\n```"), { title: "One", body: "", code: null, narration: "The water." });
	});
	it("says when nobody asked for one", () => {
		const reader = new OpeningReader();
		reader.take("N");
		assert.equal(reader.declined, undefined);
		assert.deepEqual(reader.take("O"), []);
		assert.equal(reader.declined, true);
	});
});

describe("pictures", () => {
	const plain: SlideText = { title: "Words", body: "- One", code: null, narration: "One." };
	const picture: SlideText = { ...plain, title: "Picture", body: "```mermaid\nflowchart LR\n  a --> b\n```" };
	it("have to come after two slides without", () => {
		checkPictures([plain, plain], [DRAWN], 2);
		checkPictures([picture], [plain, plain], 1);
		checkPictures([plain, plain], [picture, plain, plain], 2);
		assert.throws(() => checkPictures([plain], [plain, plain], 1), /number 3 in a row .*[\s\S]*sequenceDiagram/);
		assert.throws(() => checkPictures([plain, plain], [plain], 0), /number 3 in a row/);
	});
	it("don't stop a slide elsewhere", () => {
		checkPictures([plain, plain, plain], [picture], 3);
	});
});

describe("thinking", () => {
	const low = (payload: unknown, thinkingLevelMap?: Model<Api>["thinkingLevelMap"]) =>
		// Cast: the levels are all that is read of a model.
		thinkingLess({ thinkingLevelMap } as Model<Api>, payload);
	it("is switched off where the model can, in its own word", () => {
		const levels = { off: "none", low: "low" };
		assert.deepEqual(low({ reasoning_effort: "low" }, levels), { reasoning_effort: "none" });
		assert.deepEqual(low({ reasoning: { effort: "high" } }, levels), { reasoning: { effort: "none" } });
		assert.deepEqual(low({ output_config: { effort: "high" } }, levels), { output_config: { effort: "low" } });
		assert.equal(low({ reasoning_effort: "none" }, levels), undefined);
	});
	it("is taken down to low elsewhere", () => {
		assert.deepEqual(low({ a: 1, reasoning_effort: "high" }), { a: 1, reasoning_effort: "low" });
		assert.deepEqual(low({ reasoning_effort: "max" }, { low: "brief" }), { reasoning_effort: "brief" });
		assert.deepEqual(low({ reasoning: { effort: "high", summary: "auto" } }), {
			reasoning: { effort: "low", summary: "auto" },
		});
		assert.deepEqual(low({ output_config: { effort: "medium" } }), { output_config: { effort: "low" } });
	});
	it("stays as it is where it is low already, or the model has no low", () => {
		for (const payload of [{}, { reasoning_effort: "none" }, { reasoning: null }, "text"])
			assert.equal(low(payload), undefined);
		assert.equal(low({ reasoning_effort: "high" }, { low: null }), undefined);
	});
});

describe("a diagram", () => {
	const later = (kind: "parts" | "story", parts: string[], there: string[], next: string[]) => [
		...laterParts(kind, parts, new Set(there), new Set(next)),
	];
	it("shows a part and its arrows when the voice comes to it", () => {
		const parts = ["you", "agent", "my_page", "L_you_agent_0", "L_agent_my_page_0"];
		assert.deepEqual(later("parts", parts, ["agent"], ["my_page"]), ["my_page", "L_agent_my_page_0"]);
		assert.deepEqual(later("parts", parts, ["agent", "my_page"], ["agent"]), []);
		// An arrow brings its ends.
		assert.deepEqual(later("parts", parts, ["L_you_agent_0"], ["agent", "my_page"]), [
			"my_page",
			"L_agent_my_page_0",
		]);
	});
	it("tells a sequence in order, with everyone there from the start", () => {
		const parts = ["A", "S", "i0", "i1", "i2", "i3"];
		assert.deepEqual(later("story", parts, [], ["A", "i1"]), ["i0", "i1", "i2", "i3"]);
		assert.deepEqual(later("story", parts, ["i1"], ["i3"]), ["i2", "i3"]);
		assert.deepEqual(later("story", parts, ["i1"], ["S"]), []);
	});
});

/** A session whose opening's writer and agent answer as `agent` and `writer` say, and what was asked of either. */
async function inSession(
	{
		writer,
		agent,
		company = async () => "",
	}: {
		readonly writer: string;
		readonly agent: readonly (string | { readonly code: string })[];
		/** What the writer answers when it is to go on. */
		readonly company?: (asked: { readonly agent: Message[][] }) => Promise<string>;
	},
	work: (h: TestHarness, asked: { readonly agent: Message[][] }) => Promise<void>,
	/** Before the agent's first answer. */
	first: (server: TestServer, messages: readonly Message[]) => Promise<void> = async () => {},
): Promise<void> {
	const plugin = await pluginWithFakeVoice();
	const server = await testServer({ plugins: [plugin, TEST_MODEL_PROVIDER] }, context);
	try {
		const h = await testHarness(server, { plugins: [plugin] }, context);
		try {
			const asked: { agent: Message[][] } = { agent: [] };
			const answer = async ({ messages }: { readonly messages: readonly Message[] }) => {
				if (JSON.stringify(messages[0]).includes("first half minute"))
					return fauxAssistantMessage([fauxText(writer)]);
				if (JSON.stringify(messages[0]).includes("keep them company"))
					return fauxAssistantMessage([fauxText(await company(asked))]);
				if (asked.agent.length === 0) await first(server, messages);
				const next = agent[asked.agent.length] ?? "Done.";
				asked.agent.push([...messages]);
				if (typeof next === "string") return fauxAssistantMessage([fauxText(next)]);
				const code = `const walkthrough = ${JSON.stringify(idIn(messages))};
					const w = (name) => tools["rahimnathwani__walkthroughs__walkthrough__" + name];
					${next.code}`;
				return fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" });
			};
			h.respond(Array.from({ length: agent.length + 8 }, () => answer));
			await work(h, asked);
		} finally {
			await h.close(context);
		}
	} finally {
		await server.close(context);
		await rm(plugin, { recursive: true, force: true });
	}
}

/** What a model is told of the walkthrough beside a request, and before its next step. */
const idIn = (messages: readonly Message[]) =>
	/<walkthrough-started walkthrough=\\"([^"\\]+)/.exec(JSON.stringify(messages))?.[1];
const clockIn = (messages: readonly Message[]) =>
	/<walkthrough-clock>(.+?)<\/walkthrough-clock>/.exec(JSON.stringify(messages))?.[1];

/** Adds the agent's own slide. */
const ADD = {
	code: `return await w("add")({ walkthrough, slides: [{ title: "Mine", narration: "It is one page of HTML." }] });`,
};
/** Answers the slides' titles once \`condition\` holds. */
const titlesWhen = (condition: string) => `for (;;) {
	const { slides, finished } = await w("read")({ walkthrough });
	const titles = slides.map(({ title }) => title);
	if (${condition}) return titles;
}`;

describe("in a session", () => {
	it("a walkthrough begins with the request, and the agent goes on with it", async () => {
		await inSession({ writer: OPENING, agent: [{ code: "return 1" }, "That's how."] }, async (h, asked) => {
			await h.ask("Make a walkthrough of how widgets work", context);
			const [first, second] = asked.agent;
			const walkthrough = idIn(first!);
			assert.ok(walkthrough);
			assert.equal(idIn(second!), walkthrough);
			assert.match(clockIn(first!)!, /You have added no slides yet\. Add one slide in this step/);
			// What came before the clock is the same in each request, for the provider's cache.
			assert.deepEqual(second!.slice(0, first!.length - 1), first!.slice(0, -1));
			// The next message gets its own answer, and nothing of a clock.
			await h.ask("Thanks!", context);
			assert.equal(clockIn(asked.agent[2]!), undefined);
			assert.equal(idIn(asked.agent[2]!), walkthrough);
		});
	});
	it("someone who has seen the opening gets company until the agent has a slide", async () => {
		const agent = [{ code: titlesWhen(`titles.includes("Like a note on a desk")`) }, ADD, "That's how."];
		await inSession({ writer: OPENING, agent, company: async () => COMPANY }, async (h, asked) => {
			await h.ask("Make a walkthrough of how widgets work", context);
			// The agent knows what was said without reading it.
			const [before, after] = [clockIn(asked.agent[1]!)!, clockIn(asked.agent[2]!)!];
			assert.match(before, /added no slides yet.*- Like a note on a desk: It is like a note that somebody leaves/);
			assert.match(after, /You have added 1\..*don't repeat:.*- Mine/);
		});
	});
	it("company that comes after the agent's first slide stays away", async () => {
		const agent = [ADD, "That's how.", { code: titlesWhen("finished") }];
		const company = async (asked: { readonly agent: Message[][] }) => {
			while (asked.agent.length < 2) await new Promise((resolve) => setTimeout(resolve, 10));
			return COMPANY;
		};
		await inSession({ writer: OPENING, agent, company }, async (h) => {
			await h.ask("Make a walkthrough of how widgets work", context);
			await h.ask("Thanks!", context);
			assert.match(h.results().at(-1)!.text, /"What to watch for","Mine"\]/);
		});
	});
	it("the agent goes on when someone deletes the walkthrough", async () => {
		await inSession(
			{ writer: OPENING, agent: [{ code: "return 1" }, "That's how."] },
			async (h, asked) => {
				await h.ask("Make a walkthrough of how widgets work", context);
				assert.equal(asked.agent.length, 2);
				assert.equal(idIn(asked.agent[1]!), idIn(asked.agent[0]!));
				assert.equal(clockIn(asked.agent[1]!), undefined);
			},
			async (server, messages) => {
				// Cast: the note names the walkthrough by its id.
				const thing = idIn(messages) as WalkthroughId;
				await server.host.root(async (ctx) => (await ctx.get(Things, {})).remove({ thing }, ctx), context);
			},
		);
	});
	it("a message that only speaks of one starts none", async () => {
		await inSession({ writer: "NO", agent: ["Sure."] }, async (h, asked) => {
			await h.ask("Was the last walkthrough too long?", context);
			assert.equal(asked.agent.length, 1);
			assert.equal(idIn(asked.agent[0]!), undefined);
		});
	});
	it("a writer that fails doesn't stop the agent", async () => {
		await inSession({ writer: "I would love to!", agent: ["That's how."] }, async (h, asked) => {
			await h.ask("Can you do that as a walkthrough?", context);
			assert.equal(idIn(asked.agent[0]!), undefined);
		});
	});
});
