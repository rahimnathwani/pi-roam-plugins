// A number's login: what is stored is sealed, survives a restart, and can't be moved between records.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { it } from "node:test";
import { proto } from "baileys";
import { openLogin, type Records, Sealer } from "../whatsapp/login.ts";

function memory() {
	const stored = new Map<string, string>();
	const writes: string[][] = [];
	const records: Records = {
		read: async (names) => new Map(names.flatMap((name) => (stored.has(name) ? [[name, stored.get(name)!]] : []))),
		write: async (changes) => {
			writes.push([...changes.keys()]);
			for (const [name, sealed] of changes) sealed === null ? stored.delete(name) : stored.set(name, sealed);
		},
	};
	return { stored, writes, records };
}

it("opens again what it saved", async () => {
	const { records } = memory();
	const key = randomBytes(32);
	const login = await openLogin(records, new Sealer(key));
	login.state.creds.me = { id: "15550001111:7@s.whatsapp.net", lid: "900:7@lid" };
	await login.save();
	const session = randomBytes(40);
	const syncKey = proto.Message.AppStateSyncKeyData.fromObject({ keyData: randomBytes(32), timestamp: 5 });
	await login.state.keys.set({ session: { "1.0": session }, "app-state-sync-key": { AAAA: syncKey } });

	const again = await openLogin(records, new Sealer(key));
	// JSON leaves out what is undefined, which is the same to Baileys.
	assert.equal(JSON.stringify(again.state.creds), JSON.stringify(login.state.creds));
	assert.ok(Buffer.isBuffer(again.state.creds.noiseKey.private));
	assert.deepEqual(await again.state.keys.get("session", ["1.0", "2.0"]), { "1.0": session });
	const { AAAA } = await again.state.keys.get("app-state-sync-key", ["AAAA"]);
	assert.deepEqual(Buffer.from(AAAA.keyData!), Buffer.from(syncKey.keyData!));
});

it("stores nothing readable, and opens nothing with another key or under another name", async () => {
	const { stored, records } = memory();
	const key = randomBytes(32);
	const login = await openLogin(records, new Sealer(key));
	login.state.creds.me = { id: "15550001111@s.whatsapp.net" };
	await login.save();
	await login.state.keys.set({ session: { a: Buffer.from("alpha"), b: Buffer.from("beta") } });
	assert.ok([...stored.values()].every((sealed) => !Buffer.from(sealed, "base64").includes("15550001111")));

	await assert.rejects(openLogin(records, new Sealer(randomBytes(32))));
	stored.set("session:a", stored.get("session:b")!);
	await assert.rejects(async () => login.state.keys.get("session", ["a"]));
});

it("writes what changes together at once, deletes what is null, and keeps no message secrets", async () => {
	const { stored, writes, records } = memory();
	const { state } = await openLogin(records, new Sealer(randomBytes(32)));
	await state.keys.set({ session: { a: Buffer.from("1") }, "sender-key": { b: Buffer.from("2") } });
	assert.deepEqual(writes, [["session:a", "sender-key:b"]]);
	await state.keys.set({ session: { a: null }, "message-secret": { m: { secret: randomBytes(32) } } });
	assert.deepEqual([...stored.keys()], ["sender-key:b"]);
	await state.keys.set({ "message-secret": { m: { secret: randomBytes(32) } } });
	assert.equal(writes.length, 2);
});
