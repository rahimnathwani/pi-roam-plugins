// Linking a number, keeping it connected, and letting it go.
import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { BACKGROUND_CONTEXT as context, until, withTicks } from "@earendil-works/pi-roam/v1";
import { Things } from "@earendil-works/pi-roam/v1/server";
import { person, within } from "@earendil-works/pi-roam/v1/testing";
import { NumberKind } from "../contract.ts";
import { ANN, BOB, BOT } from "./fake-whatsapp.ts";
import { Setup } from "./setup.ts";

let s: Setup;
afterEach(() => s?.close());

it("links with a code typed on the phone", async () => {
	s = await Setup.start(["Hi"]);
	await s.edit(async (edit, ctx) => {
		await edit.link({ phone: BOT.phone }, ctx);
		const pairing = await until(edit.pairing, (now) => now !== null, within("a code", ctx));
		assert.deepEqual(pairing, { kind: "code", code: "ABCD1234" });
	});
	s.whatsapp.latest().confirm();
	assert.deepEqual(await s.status("connected"), { kind: "connected", number: BOT.phone, restricted: false });
	s.whatsapp.say(ANN, "hello");
	assert.equal((await s.whatsapp.waitFor(1)).content.text, "Hi");
	const { config } = s.whatsapp.latest();
	assert.equal(config.syncFullHistory, false);
	assert.equal(config.shouldSyncHistoryMessage?.({} as never), false, "no history from before the link");
});

it("lets an unused code expire, and links afterwards", async () => {
	s = await Setup.start([]);
	// A code to type sets the account before any phone confirmed it: that is no login to try again with.
	await s.edit(async (edit, ctx) => {
		await edit.link({ phone: BOT.phone }, ctx);
		await until(edit.pairing, (now) => now !== null, within("a code", ctx));
	});
	assert.equal(s.whatsapp.latest().drop(408), false, "no retry");
	assert.equal((await s.status("failed")).reason, "expired");
	await s.link();
});

it("can be cancelled, and a restart forgets a link nobody finished", async () => {
	s = await Setup.start([]);
	const show = () =>
		s.edit(async (edit, ctx) => {
			await edit.link({ phone: null }, ctx);
			await until(edit.pairing, (now) => now?.kind === "qr", within("a QR code", ctx));
		});
	await show();
	await s.edit((edit, ctx) => edit.cancelLink({}, ctx));
	await s.status("unlinked");
	assert.ok(s.whatsapp.latest().destroyed);
	await show();
	await s.restart();
	await s.status("unlinked");
	await s.link();
});

it("reconnects after an outage and answers what was written meanwhile, but not what is a day old", async () => {
	s = await Setup.linked(["Caught up"]);
	const { whatsapp } = s;
	assert.notEqual(whatsapp.latest().drop(428), false, "it tries again");
	await s.status("connected");
	whatsapp.say(ANN, "ancient", { late: true, age: 25 * 60 * 60 });
	const id = whatsapp.say(ANN, "while you were out", { late: true, age: 600 });
	assert.equal((await whatsapp.waitFor(1)).content.text, "Caught up");
	assert.deepEqual(whatsapp.read, [id]);
});

it("holds an answer until the connection is back", async () => {
	s = await Setup.linked(["Patience"]);
	const { whatsapp } = s;
	const connection = whatsapp.latest();
	whatsapp.say(ANN, "hello");
	connection.open = false;
	connection.emit("connection.update", { connection: "close" });
	await s.answered(await s.session(), "Patience");
	await sleep(100);
	assert.equal(whatsapp.sent.length, 0);
	connection.opened();
	assert.equal((await whatsapp.waitFor(1)).content.text, "Patience");
});

it("connects by itself when a login can't be opened yet after a restart", async () => {
	s = await Setup.linked(["Awake"]);
	const { whatsapp } = s;
	whatsapp.failStarts(2);
	await s.restart();
	await s.status("connected");
	whatsapp.say(ANN, "hello");
	assert.equal((await whatsapp.waitFor(1)).content.text, "Awake");
});

it("sends an answer again, as the same message, when the connection breaks meanwhile", async () => {
	s = await Setup.linked(["Through"]);
	const { whatsapp } = s;
	whatsapp.breakSends(1);
	whatsapp.say(ANN, "hello");
	assert.equal((await whatsapp.waitFor(1)).content.text, "Through");
	assert.equal(whatsapp.sendIds.length, 2);
	assert.ok(whatsapp.sendIds[0]);
	assert.equal(whatsapp.sendIds[0], whatsapp.sendIds[1], "WhatsApp shows one id once");
});

it("connects as WhatsApp's current version when its own is refused as too old", async () => {
	s = await Setup.linked([]);
	const { whatsapp } = s;
	const before = whatsapp.connections.length;
	whatsapp.latest().drop(405);
	await s.withNumber((number, ctx) =>
		until(
			number.status!,
			(now) => now.kind === "connected" && whatsapp.connections.length > before,
			within("the new version", ctx),
		),
	);
	assert.deepEqual(whatsapp.latest().config.version, [2, 3000, 42]);
	whatsapp.latest().drop(405);
	assert.equal((await s.status("failed")).reason, "outdated", "once: no loop");
});

it("says why it stopped, tries again when asked, and shows a restriction", async () => {
	s = await Setup.linked([]);
	const { whatsapp } = s;
	whatsapp.latest().emit("connection.update", { reachoutTimeLock: { isActive: true } });
	await s.withNumber((number, ctx) =>
		until(number.status!, (now) => now.kind === "connected" && now.restricted, within("the restriction", ctx)),
	);
	whatsapp.latest().drop(440);
	assert.equal((await s.status("failed")).reason, "replaced");
	// Also when that fails at first.
	whatsapp.failStarts(1);
	await s.edit((edit, ctx) => edit.setEnabled({ enabled: true }, ctx));
	await s.status("connected");
});

it("forgets the login when the phone removes the device, and keeps the owner and sessions", async () => {
	s = await Setup.linked(["One", "Two"]);
	const { whatsapp } = s;
	whatsapp.say(ANN, "hello");
	await whatsapp.waitFor(1);
	const session = await s.session();
	whatsapp.latest().drop(401);
	assert.equal((await s.status("failed")).reason, "logged-out");
	await s.restart();
	await s.status("unlinked");
	await s.link();
	whatsapp.say(ANN, "back again");
	await whatsapp.waitFor(2);
	assert.equal(await s.session(), session);
});

it("goes offline when switched off, and removes the device when unlinked or deleted", async () => {
	s = await Setup.linked(["Late"]);
	const { whatsapp } = s;
	await s.edit((edit, ctx) => edit.setEnabled({ enabled: false }, ctx));
	await s.status("off");
	assert.ok(whatsapp.latest().destroyed);
	assert.deepEqual(whatsapp.logouts, []);
	await s.edit((edit, ctx) => edit.setEnabled({ enabled: true }, ctx));
	await s.status("connected");
	await s.edit((edit, ctx) => edit.unlink({}, ctx));
	await s.status("unlinked");
	assert.equal(whatsapp.logouts.length, 1);
	await s.link();
	await s.server.host.root(async (ctx) => (await ctx.get(Things, {})).remove({ thing: s.number }, ctx), context);
	const deadline = Date.now() + 10_000;
	while (whatsapp.logouts.length < 2 && Date.now() < deadline) await sleep(20);
	assert.equal(whatsapp.logouts.length, 2);
	assert.ok(whatsapp.latest().destroyed);
});

it("shows a viewer the state, but nothing that links a phone, and lets them change nothing", async () => {
	s = await Setup.start([]);
	await s.edit(async (edit, ctx) => {
		await edit.link({ phone: null }, ctx);
		await until(edit.pairing, (now) => now?.kind === "qr", within("a QR code", ctx));
	});
	const eve = await person(s.server, { name: "Eve", in: [s.pi], role: "viewer" }, context);
	await (await s.server.client(eve, context)).root(async (ctx) => {
		const number = await ctx.get(NumberKind.contract, { workspace: s.pi, thing: s.number });
		await until(number.status!, (now) => now.kind === "linking", within("the state", ctx));
		assert.equal(withTicks(number, "edit"), undefined);
		// Asked for all the same, past the types and the page: the server is what refuses.
		const pairing = (async () => until(number.pairing!, () => true, within("the QR code", ctx)))();
		await assert.rejects(pairing);
		await assert.rejects(async () => number.setOwner!({ owner: BOB.phone }, ctx));
		await assert.rejects(async () => number.link!({ phone: null }, ctx));
	}, context);
	assert.equal(await s.withNumber((number, ctx) => until(number.owner!, () => true, ctx)), ANN.phone);
});

it("refuses a password in a speech server's address", async () => {
	s = await Setup.linked([]);
	await assert.rejects(
		s.edit((edit, ctx) => edit.setSpeech({ url: "https://me:pass@speech.example/v1", model: "m", key: "" }, ctx)),
	);
});
