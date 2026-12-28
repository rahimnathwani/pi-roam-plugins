// A real Pi Roam server and workers with a scripted model, a WhatsApp number in it, and WhatsApp's stand-in.
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	idOf,
	type PiRoamPrincipal,
	type Reference,
	type SessionId,
	ThingsList,
	until,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { inputAuthor } from "@earendil-works/pi-roam/v1/harness";
import { makeThing, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentConversation, AgentKind, SessionDefaultsKind } from "@earendil-works/pi-roam/v1/sessions";
import {
	ids,
	owner as machineOwner,
	type PagePerson,
	TEST_MODEL_PROVIDER,
	type TestServer,
	testModelProvider,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import type { ConversationView } from "@earendil-works/pi-roam/v1/web";
import { type NumberId, NumberKind, type NumberStatus } from "../contract.ts";
import { ANN, startWhatsApp } from "./fake-whatsapp.ts";

type NumberRef = Reference<typeof NumberKind.contract>;
const editable = (number: NumberRef) => withTicks(number, "edit")!;
type Edit = ReturnType<typeof editable>;

export class Setup {
	server: TestServer;
	readonly whatsapp: Awaited<ReturnType<typeof startWhatsApp>>;
	readonly owner: PagePerson;
	readonly pi: WorkspaceId;
	readonly number: NumberId;

	private constructor(fields: Pick<Setup, "server" | "whatsapp" | "owner" | "pi" | "number">) {
		this.server = fields.server;
		this.whatsapp = fields.whatsapp;
		this.owner = fields.owner;
		this.pi = fields.pi;
		this.number = fields.number;
	}

	/** A number whose owner is Ann, not linked yet, and a model that answers with `script`, one line per run. */
	static async start(script: readonly string[]): Promise<Setup> {
		const whatsapp = await startWhatsApp();
		const server = await testServer({ plugins: [whatsapp.plugin, TEST_MODEL_PROVIDER] }, context);
		const setup = await Setup.on(server, whatsapp, script);
		await setup.edit((edit, ctx) => edit.setOwner({ owner: ANN.phone }, ctx));
		return setup;
	}

	/** A new number on `server`, with no owner yet. */
	static async on(server: TestServer, whatsapp: Setup["whatsapp"], script: readonly string[]): Promise<Setup> {
		const owner = await machineOwner(server, context);
		const pi = await server.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
		const { thing: number } = await server.host.root(
			async (ctx) =>
				makeThing(
					await ctx.get(Things, {}),
					NumberKind,
					{ workspace: pi, name: "WhatsApp", input: {}, by: { kind: "person", person: owner.person } },
					ctx,
				),
			context,
		);
		const setup = new Setup({ server, whatsapp, owner, pi, number });
		await setup.#answerWith(script);
		return setup;
	}

	static async linked(script: readonly string[]): Promise<Setup> {
		const setup = await Setup.start(script);
		await setup.link();
		return setup;
	}

	async close() {
		await this.server.close(context);
		await this.whatsapp.close();
	}

	async restart() {
		this.server = await this.server.restart(context);
	}

	async asOwner<T>(work: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T> {
		return (await this.server.client(this.owner, context)).root(work, context);
	}

	withNumber<T>(work: (number: NumberRef, ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T> {
		return this.asOwner(async (ctx) =>
			work(await ctx.get(NumberKind.contract, { workspace: this.pi, thing: this.number }), ctx),
		);
	}

	edit<T>(work: (edit: Edit, ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T> {
		return this.withNumber((number, ctx) => work(editable(number), ctx));
	}

	/** Waits for a status of `kind` and answers it. */
	status<K extends NumberStatus["kind"]>(kind: K): Promise<Extract<NumberStatus, { kind: K }>> {
		return this.withNumber(
			async (number, ctx) =>
				(await until(number.status!, (now) => now.kind === kind, within(`status ${kind}`, ctx))) as Extract<
					NumberStatus,
					{ kind: K }
				>,
		);
	}

	/** Links the number by its QR code, as a phone would. */
	async link() {
		await this.edit(async (edit, ctx) => {
			await edit.link({ phone: null }, ctx);
			await until(edit.pairing, (now) => now?.kind === "qr", within("a QR code", ctx));
		});
		this.whatsapp.latest().confirm();
		await this.status("connected");
	}

	async groupOn(chat: string, audience: "owner" | "everyone") {
		await this.withNumber((number, ctx) =>
			until(number.groups!, (all) => all.some((group) => group.chat === chat), within("the group", ctx)),
		);
		await this.edit(async (edit, ctx) => {
			await edit.switchGroup({ chat, on: true }, ctx);
			await edit.setAudience({ chat, audience }, ctx);
		});
	}

	/** The session of `chat`, or of the private chat, once it has one other than `not`. */
	session(chat?: string, not?: SessionId): Promise<SessionId> {
		return this.withNumber(async (number, ctx) => {
			if (chat === undefined)
				return (await until(number.direct!, (now) => now !== null && now !== not, within("the session", ctx)))!;
			const groups = await until(
				number.groups!,
				(all) => all.some((group) => group.chat === chat && group.session !== null && group.session !== not),
				within("the group's session", ctx),
			);
			return groups.find((group) => group.chat === chat)!.session!;
		});
	}

	async feed(session: SessionId, ctx: Ctx<PiRoamPrincipal>) {
		const things = await ctx.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
		const [row] = (await until(things.list, (list) => list.rows.length > 0, within("the agent", ctx))).rows;
		const agent = await ctx.get(AgentKind.contract, { workspace: session, thing: idOf(AgentKind, row!)! });
		const main = (await until(agent.main, (key) => key !== null, within("its conversation", ctx)))!;
		return ctx.get(AgentConversation, { session, conversation: main });
	}

	/** What the session's agent was given: each input's author and text, oldest first. */
	inputs(session: SessionId): Promise<{ author: string; text: string }[]> {
		return this.asOwner(async (ctx) => {
			const feed = await this.feed(session, ctx);
			const view = (await until(
				withTicks(feed, "read")!.view,
				(now) => now !== null,
				within("the conversation", ctx),
			)) as ConversationView;
			return view.entries.flatMap((entry) => {
				const author = inputAuthor(entry);
				const message = entry.model?.[0];
				if (author === undefined || message?.role !== "user" || typeof message.content === "string") return [];
				const text = message.content.map((part) => (part.type === "text" ? part.text : "")).join("");
				return [{ author: String(author.name), text }];
			});
		});
	}

	/** Waits until the agent answered `text`, sent anywhere or not. */
	answered(session: SessionId, text: string): Promise<void> {
		return this.asOwner(async (ctx) => {
			const feed = await this.feed(session, ctx);
			await until(
				withTicks(feed, "read")!.view,
				(view) =>
					((view as ConversationView | null)?.entries ?? []).some((entry) => {
						const message = entry.model?.[0];
						return (
							message?.role === "assistant" &&
							message.content.map((part) => (part.type === "text" ? part.text : "")).join("") === text
						);
					}),
				within(`the answer ${text}`, ctx),
			);
		});
	}

	async #answerWith(script: readonly string[]) {
		const provider = await testModelProvider(this.server, { workspace: this.pi, by: this.owner, script }, context);
		const defaults = await until(
			(await this.server.host.get(OneThing, { kind: SessionDefaultsKind.name }, context)).thing,
			(id) => id !== "",
			within("Pi's session defaults", context),
		);
		await this.asOwner(async (ctx) => {
			const ref = await ctx.get(SessionDefaultsKind.contract, {
				workspace: this.pi,
				thing: ids.thing(defaults, SessionDefaultsKind),
			});
			await withTicks(ref, "edit")!.setFields(
				{ model: { provider, model: ids.model("faux-1"), thinking: "off" } },
				ctx,
			);
		});
	}
}
