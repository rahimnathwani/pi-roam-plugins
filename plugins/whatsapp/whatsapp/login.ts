// A linked number's login: Baileys' credentials and Signal keys. Whoever holds these can read and write as the number,
// so each record is sealed (AES-256-GCM) with a key that lives in Pi's Secrets, and only the sealed text is stored.
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import {
	type AuthenticationCreds,
	type AuthenticationState,
	BufferJSON,
	initAuthCreds,
	proto,
	type SignalDataTypeMap,
	type SignalKeyStore,
} from "baileys";

export const KEY_BYTES = 32;
const NONCE_BYTES = 12;
const TAG_BYTES = 16;
const CREDENTIALS = "creds";

/** Seals text for one record. The record's name is authenticated, so a stored value can't stand in for another's. */
export class Sealer {
	readonly #key: Uint8Array;

	constructor(key: Uint8Array) {
		if (key.length !== KEY_BYTES) throw new Error("whatsapp: a login key has 32 bytes");
		this.#key = Uint8Array.from(key);
	}

	seal(record: string, text: string): string {
		const nonce = randomBytes(NONCE_BYTES);
		const cipher = createCipheriv("aes-256-gcm", this.#key, nonce).setAAD(Buffer.from(record));
		const sealed = Buffer.concat([cipher.update(text, "utf8"), cipher.final()]);
		return Buffer.concat([nonce, cipher.getAuthTag(), sealed]).toString("base64");
	}

	open(record: string, sealed: string): string {
		const bytes = Buffer.from(sealed, "base64");
		const decipher = createDecipheriv("aes-256-gcm", this.#key, bytes.subarray(0, NONCE_BYTES), {
			authTagLength: TAG_BYTES,
		})
			.setAAD(Buffer.from(record))
			.setAuthTag(bytes.subarray(NONCE_BYTES, NONCE_BYTES + TAG_BYTES));
		return Buffer.concat([decipher.update(bytes.subarray(NONCE_BYTES + TAG_BYTES)), decipher.final()]).toString(
			"utf8",
		);
	}
}

/** Where sealed records are kept. `write` is one transaction: Signal keys that change together are stored together. */
export interface Records {
	read(names: readonly string[]): Promise<ReadonlyMap<string, string>>;
	write(records: ReadonlyMap<string, string | null>): Promise<void>;
}

export interface Login {
	readonly state: AuthenticationState;
	/** Stores the credentials as they are now, after any save under way. */
	save(): Promise<void>;
}

/** The login stored in `records`, or a new one that isn't linked to a phone yet. */
export async function openLogin(records: Records, sealer: Sealer): Promise<Login> {
	const stored = (await records.read([CREDENTIALS])).get(CREDENTIALS);
	const creds: AuthenticationCreds =
		stored === undefined ? initAuthCreds() : JSON.parse(sealer.open(CREDENTIALS, stored), BufferJSON.reviver);
	let saving = Promise.resolve();
	return {
		state: { creds, keys: keyStore(records, sealer) },
		save: () => {
			const text = JSON.stringify(creds, BufferJSON.replacer);
			saving = saving
				.catch(() => {})
				.then(() => records.write(new Map([[CREDENTIALS, sealer.seal(CREDENTIALS, text)]])));
			return saving;
		},
	};
}

function keyStore(records: Records, sealer: Sealer): SignalKeyStore {
	return {
		get: async <T extends keyof SignalDataTypeMap>(type: T, ids: string[]) => {
			const names = new Map(ids.map((id) => [recordName(type, id), id]));
			const found: Record<string, SignalDataTypeMap[T]> = {};
			for (const [name, sealed] of await records.read([...names.keys()])) {
				const value = JSON.parse(sealer.open(name, sealed), BufferJSON.reviver);
				// Baileys reads this one as a protobuf message, not as the plain object JSON gives.
				found[names.get(name)!] =
					type === "app-state-sync-key" ? proto.Message.AppStateSyncKeyData.fromObject(value) : value;
			}
			return found;
		},
		set: async (data) => {
			const changes = new Map<string, string | null>();
			for (const [type, values] of Object.entries(data)) {
				// One secret per message ever seen, kept to decrypt later poll votes and edits. The bridge reads
				// neither, so it keeps no such trace of people's messages.
				if (type === "message-secret") continue;
				for (const [id, value] of Object.entries(values ?? {})) {
					const name = recordName(type, id);
					changes.set(name, value ? sealer.seal(name, JSON.stringify(value, BufferJSON.replacer)) : null);
				}
			}
			if (changes.size > 0) await records.write(changes);
		},
	};
}

function recordName(type: string, id: string): string {
	return `${type}:${id}`;
}
