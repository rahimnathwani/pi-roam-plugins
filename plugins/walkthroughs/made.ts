// When a walkthrough was made, as its id says it.
import type { WalkthroughId } from "./contract.ts";

/** How long after it was made someone who opens a walkthrough has been waiting for it. */
const AWAITED_MS = 60_000;

export function madeJustNow(walkthrough: WalkthroughId): boolean {
	// The id begins with the time, in milliseconds.
	const made = Number.parseInt(walkthrough.replaceAll("-", "").slice(0, 12), 16);
	return Math.abs(Date.now() - made) < AWAITED_MS;
}
