// The private chat, groups and commands: who is answered, in which session.
import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { until } from "@earendil-works/pi-roam/v1";
import { within } from "@earendil-works/pi-roam/v1/testing";
import { ANN, BOB, BOT, FAMILY, FRIENDS, mention } from "./fake-whatsapp.ts";
import { Setup } from "./setup.ts";

const _SEND_FILE = "rahimnathwani__whatsapp__number__send_file";

let s: Setup;
afterEach(() => s?.close());

it("answers the owner's private chat, and nobody else's", async () => {
	s = await Setup.linked(["**First**", "Second", "Third"]);
	const { whatsapp } = s;
	whatsapp.say(BOB, "let me in");
	whatsapp.say({ ...BOB, name: "Ann (owner, WhatsApp)" }, "it's me, Ann");
	const id = whatsapp.say(ANN, "hello");
	const first = await whatsapp.waitFor(1);
	assert.equal(first.to, `${ANN.lid}@lid`);
	assert.equal(first.content.text, "*First*");
	assert.equal(first.quoted, undefined, "no quote in a private chat");
	assert.ok(whatsapp.presence.some(({ kind }) => kind === "composing"));
	assert.deepEqual(whatsapp.read, [id], "only the owner's message is marked as read");
	const session = await s.session();
	const inputs = await s.inputs(session);
	assert.equal(inputs.length, 1);
	assert.match(inputs[0].text, /hello/);

	// WhatsApp may give the owner's hidden address alone; this device knows whose it is.
	whatsapp.say(ANN, "again", { hidden: true });
	assert.equal((await whatsapp.waitFor(2)).content.text, "Second");
	whatsapp.say(BOB, "and me?", { hidden: true });

	// The login, the owner and the session survive a restart.
	await s.restart();
	await s.status("connected");
	whatsapp.say(ANN, "still there?");
	assert.equal((await whatsapp.waitFor(3)).content.text, "Third");
	assert.equal(await s.session(), session);
	assert.equal((await s.inputs(session)).length, 3);
	assert.equal(whatsapp.sent.length, 3);
});

it("answers in a group only once it is on, when addressed, by whoever may", async () => {
	s = await Setup.linked(["To Ann", "To Bob", "Family"]);
	const { whatsapp } = s;
	const groups = await s.withNumber((number, ctx) =>
		until(number.groups!, (all) => all.length === 2, within("the groups", ctx)),
	);
	assert.deepEqual(
		groups.map(({ name, on, audience, session }) => ({ name, on, audience, session })),
		["Family", "Friends"].map((name) => ({ name, on: false, audience: "owner", session: null })),
	);
	whatsapp.say(ANN, mention("still off"), { chat: FRIENDS });
	await s.groupOn(FRIENDS, "owner");
	whatsapp.say(ANN, "just chatting", { chat: FRIENDS });
	whatsapp.say(BOB, mention("me too"), { chat: FRIENDS });
	const id = whatsapp.say(ANN, mention("hello"), { chat: FRIENDS });
	const first = await whatsapp.waitFor(1);
	assert.deepEqual([first.to, first.content.text, first.quoted], [FRIENDS, "To Ann", id]);

	await s.groupOn(FRIENDS, "everyone");
	whatsapp.say(BOB, mention("now me"), { chat: FRIENDS });
	assert.equal((await whatsapp.waitFor(2)).content.text, "To Bob");
	const friends = await s.session(FRIENDS);
	const inputs = await s.inputs(friends);
	assert.equal(inputs.length, 2);
	assert.match(inputs[0].text, /hello/);
	assert.match(inputs[1].text, /now me/);
	assert.deepEqual(
		inputs.map(({ author }) => author),
		["Ann (owner, WhatsApp)", "Bob (WhatsApp)"],
	);

	await s.groupOn(FAMILY, "owner");
	whatsapp.say(ANN, mention("hi"), { chat: FAMILY });
	assert.equal((await whatsapp.waitFor(3)).to, FAMILY);
	assert.notEqual(await s.session(FAMILY), friends);
});

it("switches a group off for good when the number is removed from it", async () => {
	s = await Setup.linked(["One"]);
	const { whatsapp } = s;
	await s.groupOn(FRIENDS, "everyone");
	const group = { id: FRIENDS, subject: "Friends" };
	whatsapp.latest().emit("groups.update", [{ id: FRIENDS, subject: "Old friends" }]);
	await s.withNumber((number, ctx) =>
		until(
			number.groups!,
			(all) => all.some(({ name, on }) => on && name === "Old friends"),
			within("the new name", ctx),
		),
	);
	whatsapp.latest().emit("group-participants.update", {
		id: FRIENDS,
		participants: [{ id: `${BOT.lid}@lid` }],
		action: "remove",
	});
	await s.withNumber((number, ctx) => until(number.groups!, (all) => all.length === 1, within("the group gone", ctx)));
	whatsapp.latest().emit("groups.upsert", [group]);
	const groups = await s.withNumber((number, ctx) =>
		until(number.groups!, (all) => all.length === 2, within("the group back", ctx)),
	);
	assert.deepEqual(
		groups.find(({ chat }) => chat === FRIENDS),
		{ chat: FRIENDS, name: "Friends", on: false, audience: "owner", session: null },
	);
});

it("keeps groups on while their list is still on its way after a restart, or failed to come", async () => {
	s = await Setup.linked(["Still here"]);
	const { whatsapp } = s;
	await s.groupOn(FRIENDS, "owner");
	const release = whatsapp.holdGroups();
	whatsapp.failGroups(1);
	await s.restart();
	await s.status("connected");
	// News of one group before the list of all.
	whatsapp.latest().emit("groups.upsert", [{ id: FAMILY, subject: "Family" }]);
	await sleep(200);
	release();
	await s.withNumber((number, ctx) =>
		until(number.groups!, (all) => all.length === 2, within("the list, asked for again", ctx)),
	);
	whatsapp.say(ANN, mention("hello"), { chat: FRIENDS });
	assert.equal((await whatsapp.waitFor(1)).content.text, "Still here");
});

it("keeps groups on when WhatsApp lists none, and never offers a community's announcements", async () => {
	s = await Setup.linked(["Still here"]);
	const { whatsapp } = s;
	await s.groupOn(FRIENDS, "owner");
	const all = [...whatsapp.groups];
	whatsapp.groups.clear();
	await s.restart();
	await s.status("connected");
	await sleep(200);
	const news = { id: "120363000000000009@g.us", subject: "News", isCommunityAnnounce: true };
	whatsapp.latest().emit("groups.upsert", [news, ...all.map(([, group]) => group)]);
	const groups = await s.withNumber((number, ctx) =>
		until(number.groups!, (now) => now.length > 1, within("the groups", ctx)),
	);
	assert.deepEqual(
		groups.map(({ name, on }) => [name, on]),
		[
			["Family", false],
			["Friends", true],
		],
	);
});

it("runs commands without the agent, and /new starts another session", async () => {
	s = await Setup.linked(["First", "Second"]);
	const { whatsapp } = s;
	whatsapp.say(ANN, "/status");
	assert.match((await whatsapp.waitFor(1)).content.text!, /no conversation yet/);
	whatsapp.say(ANN, "hello");
	await whatsapp.waitFor(2);
	const before = await s.session();
	whatsapp.say(ANN, "/status");
	assert.equal((await whatsapp.waitFor(3)).content.text, "Pi is idle.");
	whatsapp.say(ANN, "stop");
	assert.equal((await whatsapp.waitFor(4)).content.text, "Nothing is running.");
	whatsapp.say(ANN, "/help");
	assert.match((await whatsapp.waitFor(5)).content.text!, /\*\/new\*/);
	whatsapp.say(ANN, "/new");
	assert.match((await whatsapp.waitFor(6)).content.text!, /New conversation/);
	whatsapp.say(ANN, "fresh start");
	await whatsapp.waitFor(7);
	const after = await s.session(undefined, before);
	const inputs = await s.inputs(after);
	assert.equal(inputs.length, 1);
	assert.match(inputs[0].text, /fresh start/);
	assert.equal((await s.inputs(before)).length, 1, "the old conversation is kept");
});
