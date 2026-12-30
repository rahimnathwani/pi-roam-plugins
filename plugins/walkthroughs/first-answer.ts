// The first of two answers to the same request. A provider sometimes lets a request wait for ten seconds that it answers
// in one the next time, so someone who is waiting gets a second one sent after it, and whichever speaks first is heard.
import { delay } from "./delay.ts";

/** The pieces of the first answer of `ask` that begins; a second is asked for after `patience` ms, or a failure. */
export async function* firstAnswer(
	ask: (signal: AbortSignal) => AsyncIterable<string>,
	patience: number,
	signal: AbortSignal,
): AsyncGenerator<string> {
	const first = begin(ask, signal);
	const early = await Promise.race([first.begun.catch(() => undefined), delay(patience, signal)]);
	const second = early === undefined && !signal.aborted ? begin(ask, signal) : undefined;
	const answers = second === undefined ? [first] : [first, second];
	try {
		const { answer, start } = await Promise.any(answers.map(({ begun }) => begun));
		for (const other of answers) if (other !== answer) other.stop();
		if (start.done !== true) yield start.value;
		yield* { [Symbol.asyncIterator]: () => answer.pieces };
	} catch (error) {
		// Both failed: the first says why.
		throw error instanceof AggregateError ? error.errors[0] : error;
	} finally {
		for (const answer of answers) answer.stop();
	}
}

interface Answer {
	readonly pieces: AsyncIterator<string>;
	/** Rejects when it fails before its first piece. */
	readonly begun: Promise<{ readonly answer: Answer; readonly start: IteratorResult<string> }>;
	readonly stop: () => void;
}

function begin(ask: (signal: AbortSignal) => AsyncIterable<string>, signal: AbortSignal): Answer {
	const stopped = new AbortController();
	const pieces = ask(AbortSignal.any([signal, stopped.signal]))[Symbol.asyncIterator]();
	const answer: Answer = {
		pieces,
		begun: pieces.next().then((start) => ({ answer, start })),
		stop: () => stopped.abort(),
	};
	// The slower one may fail when nobody listens any more.
	answer.begun.catch(() => {});
	return answer;
}
