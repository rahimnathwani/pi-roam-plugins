// The first of two answers: when a second one is asked for, which is heard, and what becomes of the other.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { delay } from "../delay.ts";
import { firstAnswer } from "../first-answer.ts";

const PATIENCE = 40;

/** What is heard when the answers begin after `starts` ms each, a negative one with a failure; and what was asked. */
async function heard(starts: readonly number[]) {
	const signals: AbortSignal[] = [];
	async function* ask(signal: AbortSignal) {
		const at = signals.push(signal) - 1;
		await delay(Math.abs(starts[at]!), signal);
		if (starts[at]! < 0) throw new Error(`failure ${at}`);
		if (signal.aborted) return;
		yield `${at}a`;
		await delay(5, signal);
		yield `${at}b`;
	}
	const pieces: string[] = [];
	const all = firstAnswer(ask, PATIENCE, new AbortController().signal);
	const error = await (async () => {
		for await (const piece of all) pieces.push(piece);
	})().catch((error: Error) => error.message);
	return { pieces, error, asked: signals.length, stopped: signals.every(({ aborted }) => aborted) };
}

describe("the first answer", () => {
	it("is asked for once when it comes soon", async () => {
		assert.deepEqual(await heard([1]), { pieces: ["0a", "0b"], error: undefined, asked: 1, stopped: true });
	});
	it("is the second when that begins earlier", async () => {
		assert.deepEqual(await heard([5_000, 1]), { pieces: ["1a", "1b"], error: undefined, asked: 2, stopped: true });
	});
	it("is still the first when that is the earlier one", async () => {
		assert.deepEqual((await heard([PATIENCE * 2, 5_000])).pieces, ["0a", "0b"]);
	});
	it("is asked for again at once after a failure, and fails when both do", async () => {
		assert.deepEqual((await heard([-1, 1])).pieces, ["1a", "1b"]);
		assert.equal((await heard([-1, -1])).error, "failure 0");
	});
});
