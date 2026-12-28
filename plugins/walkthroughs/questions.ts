// A person's question about a slide, sent to the main agent of the session the walkthrough is in, as that person. Who
// asks is who is signed in, never anything the question says.
import {
	type Ctx,
	forbidden,
	type Host,
	invalid,
	type KindName,
	type PiRoamPrincipal,
	type Static,
	sessionOf,
	until,
	type Watchable,
	type WorkspaceId,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import { callerKey, SessionAccess } from "@earendil-works/pi-roam/v1/server";
import { SessionControl, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { type Question, type QuestionData, QuestionEntry, type WalkthroughId } from "./contract.ts";
import { messages } from "./messages.ts";
import { paragraphsOf } from "./narration.ts";

export interface Asked {
	readonly host: Pick<Host<PiRoamPrincipal>, "root">;
	/** Where the asker sees the walkthrough. */
	readonly workspace: WorkspaceId;
	readonly walkthrough: WalkthroughId;
	/** What the asker gets there (`Gives`): whether the walkthrough lives there, and its name. */
	readonly given: Watchable<Readonly<Record<string, { readonly depth: number; readonly name: string }>>>;
	readonly place: Watchable<KindName | null>;
}

export async function ask(
	{ host, workspace, walkthrough, given, place }: Asked,
	{ title, narration }: { readonly title: string; readonly narration: string },
	{ slide, paragraph, text, requestId }: Static<typeof Question>,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<null> {
	const principal = ctx.principal;
	if (principal?.kind !== "person") throw forbidden("walkthroughs: only a person asks");
	const answers = await until(given, () => true, ctx);
	const answer = Object.hasOwn(answers, walkthrough) ? answers[walkthrough] : undefined;
	if (answer?.depth !== 0 || (await until(place, () => true, ctx)) !== SessionWorkspace.name) throw noSession();

	const session = sessionOf(workspace);
	const access = await ctx.get(SessionAccess, { session, callerKey: callerKey(principal) });
	// Watched until the question is placed: the right to send, or the walkthrough's place, may be lost meanwhile.
	const lost = new AbortController();
	const placed = new AbortController();
	const stop = (why: "send" | "session") => () => {
		if (!placed.signal.aborted) lost.abort(why);
	};
	try {
		const sends = (now: { readonly ticks: readonly string[] } | null) => now?.ticks.includes("send") === true;
		if (!sends(await until(access.answer, (now) => now !== undefined, ctx))) throw mayNotSend();
		const watching = withAbortSignal(placed.signal, ctx);
		void until(access.answer, (now) => !sends(now), watching).then(stop("send"), stop("send"));
		void until(given, (now) => now[walkthrough]?.depth !== 0, watching).then(stop("session"), stop("session"));

		const data: QuestionData = { walkthrough, name: answer.name, slide, title, text };
		const where = {
			walkthrough,
			name: answer.name,
			slide,
			title,
			at: paragraphsOf(narration)[paragraph]?.text ?? "",
		};
		await host.root(
			async (root) =>
				(await root.get(SessionControl, { session })).send(
					{
						text: element("walkthrough-question", where, text),
						author: { kind: "person", person: principal.person, name: principal.name },
						entry: { kind: QuestionEntry.kind, data },
						requestId: `${walkthrough}:${requestId}`,
						whenBusy: "followUp",
					},
					root,
				),
			withAbortSignal(lost.signal, ctx),
		);
	} catch (error) {
		if (lost.signal.reason === "send") throw mayNotSend();
		if (lost.signal.reason === "session") throw noSession();
		throw error;
	} finally {
		placed.abort();
		access.release();
	}
	return null;
}

function noSession() {
	return invalid("args", "walkthroughs: this walkthrough is in no session seen here", {
		message: messages.message("noSession"),
	});
}

function mayNotSend() {
	return forbidden("walkthroughs: you may not send to this session's agent", {
		message: messages.message("mayNotSend"),
	});
}

/** An element for the model to read. People wrote what is in it, so nothing in it can close it. */
function element(name: string, attributes: Readonly<Record<string, string>>, body: string): string {
	const said = Object.entries(attributes).map(
		([key, value]) => ` ${key}="${escaped(value).replaceAll('"', "&quot;")}"`,
	);
	return `<${name}${said.join("")}>${escaped(body)}</${name}>`;
}

function escaped(text: string): string {
	return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}
