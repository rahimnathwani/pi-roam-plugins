// Whether a message asks for a walkthrough, read from its words alone: this decides before any model has answered.

export type Asked =
	/** For one, and of what: its title can be shown and said at once. */
	| { readonly kind: "topic"; readonly topic: string }
	/** It speaks of one; a model has to say whether it asks for it, and what it would be about. */
	| { readonly kind: "maybe" };

const NAMED = /\bwalk(?:[- ]?through|(?:ing|s)?\s+(?:me|us)\s+through)\b/i;

/** How a sentence begins that asks for something. */
const POLITE = String.raw`(?:^|[.!?\n]\s*)(?:(?:hey|hi|hello|ok|okay|please|pi|now|so|and|then|let['’]?s|(?:can|could|would|will) you|i['’]?d like|i would like|i want|i need|you to)\W+)*`;
/** Any one word, since "make" may be mistyped, but none that asks or tells of one that exists. */
const VERB = String.raw`(?:(?!(?:is|isn|was|wasn|are|were|what|which|why|how|who|where|does|did|has|had|have|if|when|after|before|not|no|never|without|don|like|than|the)\b)[a-z]+\s+(?:(?:me|us)\s+)?)?`;
const REQUESTS = [
	// "Make a walkthrough of …", with a few words such as "short" between.
	new RegExp(
		String.raw`${POLITE}${VERB}(?:an?|another|one)\s+(?:[\w-]+\s+){0,3}?walk[- ]?through\s+(?:of|on|about|for|explaining|showing|covering)\s+(.+)`,
		"i",
	),
	// "Walk me through …"
	new RegExp(String.raw`${POLITE}walk\s+(?:me|us)\s+through\s+(.+)`, "i"),
];

/** A topic that only means something with what was said before, or that nobody would say aloud. */
const UNCLEAR = /^(?:th(?:is|at|e same|ese|ose)|it|its|my|our|your|me|us|what (?:you|we|i))\b|:\/\/|[`<>{}|]/i;
/** About five seconds of speech. */
const TOPIC_MAX = 90;

export function askedFor(message: string): Asked | undefined {
	if (!NAMED.test(message)) return undefined;
	const found = REQUESTS.map((request) => request.exec(message)).find((match) => match !== null);
	const topic = (found?.[1] ?? "")
		.split(/[.?!](?=\s|$)|[;\n]/)[0]!
		.replace(/[\s,:]+(?:please|thanks|thank you)?$/i, "")
		.trim();
	if (topic === "" || topic.length > TOPIC_MAX || UNCLEAR.test(topic)) return { kind: "maybe" };
	return { kind: "topic", topic: topic.charAt(0).toUpperCase() + topic.slice(1) };
}
