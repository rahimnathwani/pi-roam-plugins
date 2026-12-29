// Whether a message asks for a walkthrough, read from its words alone: this decides before any model has answered.

export type Asked =
	/** For one, and of what: its title can be shown and said at once. */
	| { readonly kind: "topic"; readonly topic: string }
	/** It speaks of one; a model has to say whether it asks for it, and what it would be about. */
	| { readonly kind: "maybe" };

const NAMED = /\bwalk(?:[- ]?through|(?:ing|s)?\s+(?:me|us)\s+through)\b/i;
/** "a walkthrough of …", with a few words such as "short" between. */
const TOPIC =
	/\b(?:an?|another|one)\s+(?:[\w-]+\s+){0,3}?walk[- ]?through\s+(?:of|on|about|for|explaining|showing|covering)\s+(.+)/i;
/** What comes before a walkthrough that isn't wanted, or not yet. */
const DOUBT = /\b(?:not|never|without|instead|don['’]?t|no need|if|when|should|after)\b/i;
/** A topic that only means something with what was said before, or that nobody would say aloud. */
const UNCLEAR = /^(?:th(?:is|at|e same|ese|ose)|it|its|my|our|your|me|us|what (?:you|we|i))\b|:\/\/|[`<>{}|]/i;
/** About five seconds of speech. */
const TOPIC_MAX = 90;

export function askedFor(message: string): Asked | undefined {
	if (!NAMED.test(message)) return undefined;
	const found = TOPIC.exec(message);
	if (found === null || DOUBT.test(message.slice(0, found.index))) return { kind: "maybe" };
	const topic = found[1]!
		.split(/[.?!](?=\s|$)|[;\n]/)[0]!
		.replace(/[\s,:]+(?:please|thanks|thank you)?$/i, "")
		.trim();
	if (topic === "" || topic.length > TOPIC_MAX || UNCLEAR.test(topic)) return { kind: "maybe" };
	return { kind: "topic", topic: topic.charAt(0).toUpperCase() + topic.slice(1) };
}
