// `WhatsAppWorker` on a session's worker, for the server alone: the chat commands, and where the session's agent works
// (the server saves attachments there).
import {
	type Admission,
	allow,
	type Context,
	type Ctx,
	constant,
	deny,
	type FacetHost,
	invalid,
	type PiRoamPrincipal,
	type SessionId,
	until,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { type ConversationKey, conversationId } from "@earendil-works/pi-roam/v1/harness";
import { AgentConversation } from "@earendil-works/pi-roam/v1/sessions";
import { InboxDoc, LiveDoc } from "@earendil-works/pi-roam/v1/worker";
import { type OpenHarness, SessionHarness, SessionSettings } from "@earendil-works/pi-roam/v1/worker/harness";
import { stopConversation } from "@earendil-works/pi-roam/v1/worker/sessions";
import { NOTHING_RUNS, WhatsAppWorker, type WorkerCommand } from "./own.ts";

const SERVER: Admission<Record<string, never>> = allow({});
const NOT_SERVER: Admission<never> = deny("whatsapp: the server only");

export function serveChatWorker(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		WhatsAppWorker,
		({ session }, _principal, _admitted, self) => {
			const harness = self.registry(SessionHarness);
			const settings = self.registry(SessionSettings);
			const opened = async (ctx: Context): Promise<OpenHarness> =>
				(await until(harness, (value) => value !== undefined, ctx))!;
			const main = async (ctx: Context): Promise<ConversationKey> => {
				const known = await until(settings, (value) => value !== undefined, ctx);
				if (!known?.known) throw invalid("args", "whatsapp: the session has no main conversation");
				return known.main;
			};
			return {
				command: async ({ command }, ctx) => ({
					text: await run(command, await opened(ctx), await main(ctx), session, ctx),
				}),
				location: async (_, ctx) => {
					const open = await opened(ctx);
					const conversation = await main(ctx);
					// A worker that just started applies its settings first; where the agent works is one of them.
					await open.ready(ctx);
					return (await open.location(conversation, ctx)) ?? null;
				},
			};
		},
		{ admit: (_params, principal) => constant(principal.kind === "server" ? SERVER : NOT_SERVER) },
	);
}

/** Runs `command` on the conversation and answers in words for the chat. */
async function run(
	command: WorkerCommand,
	open: OpenHarness,
	conversation: ConversationKey,
	session: SessionId,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<string> {
	const id = conversationId(conversation);
	const [live, inbox] = await Promise.all([
		open.durable.snapshot(LiveDoc, id, ctx),
		open.durable.snapshot(InboxDoc, id, ctx),
	]);
	const waiting = (inbox?.items ?? []).filter((item) => item.mode !== "write").length;
	const working = live?.run !== undefined;
	switch (command) {
		case "stop":
			if (!working && waiting === 0) return NOTHING_RUNS;
			await stopConversation(open, conversation, ctx);
			return "Stopped.";
		case "compact": {
			const feed = await ctx.get(AgentConversation, { session, conversation });
			const configure = withTicks(feed, "configure");
			if (!configure) return "This conversation can't be shortened from here.";
			await configure.compact({}, ctx);
			return "Shortening the conversation's memory.";
		}
		case "status": {
			const messages = waiting === 1 ? "1 message is waiting" : `${waiting} messages are waiting`;
			return [
				working ? "Pi is working." : "Pi is idle.",
				...((live?.compactions?.length ?? 0) > 0 ? ["It is shortening the conversation's memory."] : []),
				...(waiting > 0 ? [`${messages}.`] : []),
			].join(" ");
		}
	}
}
