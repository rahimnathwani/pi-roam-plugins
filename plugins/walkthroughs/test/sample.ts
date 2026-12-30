// A short walkthrough with each kind of slide, and how a test puts it into a Pi.
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type PiRoamPrincipal,
	type Reference,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { makeThing, makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { ids, owner, type TestServer, testModelProvider } from "@earendil-works/pi-roam/v1/testing";
import { type SlideText, type WalkthroughId, WalkthroughKind } from "../contract.ts";

const CODE = `export async function claim(store: Store, worker: WorkerId): Promise<Job | undefined> {
	const job = await store.oldest({ state: "waiting" });
	if (job === undefined) return undefined;

	// Only one worker's update finds the job still waiting.
	const taken = await store.update(job.id, {
		where: { state: "waiting" },
		set: { state: "running", worker, lease: Date.now() + LEASE_MS },
	});
	return taken === 1 ? job : claim(store, worker);
}`;

export const SAMPLE: readonly SlideText[] = [
	{
		title: "Two workers never run the same job",
		body: "",
		code: null,
		narration: "Many workers share one queue. Here is why no job runs twice.",
	},
	{
		title: "The database picks the winner",
		body: "- **Read** the oldest waiting job\n- **Update** it only if it still waits\n- **Zero rows** means someone was faster",
		code: { path: "src/queue/claim.ts", first: 41, text: CODE },
		narration:
			"A worker first [reads the oldest job](#42) that waits. Then it [updates that job](#46-49), but only while it is waiting.\n\nSo [zero rows](#zero-rows) means another worker was faster, and `claim` [tries again](#50).",
	},
	{
		title: "A lease brings lost jobs back",
		body: "```mermaid\ngraph LR\n  waiting[Waiting] --> running[Running]\n  running --> done[Done]\n  running -- lease ends --> waiting\n```",
		code: null,
		narration: "A [running](#running) job has a lease. When the worker dies, it goes [back to waiting](#waiting).",
	},
];

/** A slide with a drawing, two of whose parts the voice points at. */
export const DRAWN: SlideText = {
	title: "Steam needs more room than water",
	body: `\`\`\`svg
<svg viewBox="0 0 400 300">
  <g id="pot"><rect x="100" y="120" width="200" height="140" fill="#8a8f98"/></g>
  <g id="water"><rect x="112" y="180" width="176" height="70" fill="#4fa3d1"/></g>
  <g id="hot-steam"><path class="flow" d="M200 170 C190 120 210 90 200 40" stroke="#999"/></g>
</svg>
\`\`\``,
	code: null,
	narration:
		"The [water](#water) at the bottom boils, and it takes a good while until all of it has turned into [steam](#hot-steam).",
};

/** What a model writes to keep someone company. */
export const COMPANY = `TITLE: Like a note on a desk
SHOW:
\`\`\`mermaid
flowchart LR
  you[You] --> note[Note]
\`\`\`
SAY: It is like a [note](#note) that somebody leaves on your desk.`;

/** What a model writes for an opening. */
export const OPENING = `TITLE: You ask, and a small tool appears
SHOW:
\`\`\`mermaid
flowchart LR
  you[You] -->|ask| agent[Agent]
  agent -->|writes| widget[Widget]
\`\`\`
SAY: You ask your [agent](#agent) for a chart. What comes back is a little [program](#widget), and it runs right there.
---
TITLE: What to watch for
SHOW:
\`\`\`mermaid
sequenceDiagram
  participant A as Agent
  participant P as Page
  A->>P: a new version
  P-->>A: what you clicked
\`\`\`
SAY: First, how it gets [to the page](#a-new-version). Then how your clicks find [their way back](#what-you-clicked).`;

/** A slide that is only a title. */
export const slide = (title: string, narration: string): SlideText => ({ title, body: "", code: null, narration });

/** The machine's owner in the server's own workspace, where a test makes what it needs. */
async function ownPlace(server: TestServer) {
	const by = await owner(server, context);
	const pi = await server.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
	return { by, pi };
}

/** Makes a walkthrough of `slides` in `workspace`. */
export async function makeWalkthrough(
	server: TestServer,
	slides: readonly SlideText[],
	workspace?: WorkspaceId,
): Promise<{ readonly pi: WorkspaceId; readonly walkthrough: WalkthroughId }> {
	const { by, pi } = await ownPlace(server);
	const { thing } = await server.host.root(
		async (ctx) =>
			makeThing(
				await ctx.get(Things, {}),
				WalkthroughKind,
				{
					workspace: workspace ?? pi,
					name: "How the queue works",
					input: { slides: [...slides] },
					by: { kind: "person", person: by.person },
				},
				ctx,
			),
		context,
	);
	return { pi, walkthrough: thing };
}

/** Makes a session whose agent answers with `script`, one line per run. */
export async function makeSession(server: TestServer, script: readonly string[]): Promise<WorkspaceId> {
	const { by, pi } = await ownPlace(server);
	const provider = await testModelProvider(server, { workspace: pi, by, script }, context);
	const { workspace } = await server.host.root(
		async (ctx) =>
			makeWorkspace(
				await ctx.get(Things, {}),
				SessionWorkspace,
				{
					workspace: pi,
					name: "Explain the queue",
					input: { model: { provider, model: ids.model("faux-1"), thinking: "off" } },
					by: { kind: "person", person: by.person },
				},
				ctx,
			),
		context,
	);
	return workspace;
}

type WalkthroughRef = Reference<typeof WalkthroughKind.contract>;
const writable = (walkthrough: WalkthroughRef) => withTicks(walkthrough, "write")!;
export type Writing = ReturnType<typeof writable>;

/** Does `work` with the walkthrough as one who may write it. */
export async function writing<T>(
	server: TestServer,
	workspace: WorkspaceId,
	thing: WalkthroughId,
	work: (write: Writing, ctx: Ctx<PiRoamPrincipal>) => Promise<T>,
): Promise<T> {
	const client = await server.client(await owner(server, context), context);
	return client.root(
		async (ctx) => work(writable(await ctx.get(WalkthroughKind.contract, { workspace, thing })), ctx),
		context,
	);
}
