// Narration in American English to the phonemes Kokoro reads: what is said (`prose.ts`), each word in its place in the
// sentence, and the punctuation the voice breathes at. The small words and their neighbours follow misaki (Apache-2.0).
import type { Place } from "./dictionary.ts";
import { numberWords } from "./numbers.ts";
import { startsWithVowel } from "./phonemes.ts";
import { type Range, type Said, saidIn } from "./prose.ts";
import { pronounced, reading } from "./words.ts";

/** A stretch of the text and its sound: phonemes, then the punctuation and the space after it. */
export interface Sound extends Range {
	readonly phonemes: string;
	readonly after: string;
}

/** A word said, or `/phonemes/`, and what it is part of. */
interface Word {
	readonly text: string;
	/** Whether the voice pauses after it. */
	readonly pause: boolean;
}

/** What comes after a word in its clause: whether that starts with a vowel; `undefined` at its end. */
type Next = { readonly vowel: boolean | undefined; readonly word: string } | undefined;

/** The sounds of `text`, in order: `code` are its code spans. */
export function soundsOf(text: string, code: readonly Range[]): Sound[] {
	const said = saidIn(text, code);
	const afters = said.map(({ end }, at) => punctuation(text.slice(end, said[at + 1]?.start ?? text.length)));
	const words = said.map((one, at) => wordsOf(one, /[;:,.!?—…]/.test(afters[at]!)));
	const flat = words.flat();
	const phonemes = spoken(flat);
	let from = 0;
	return said.map(({ start, end }, at) => {
		const own = phonemes.slice(from, from + words[at]!.length);
		from += own.length;
		return { start, end, phonemes: own.filter(Boolean).join(" "), after: afters[at]! };
	});
}

/** The words of a reading, numbers in words. */
function wordsOf({ reading }: Said, pauseAfter: boolean): Word[] {
	const parts = reading.split(/\s+/).flatMap((part) => {
		const [, number = part, comma = ""] = /^(.*?)(,?)$/.exec(part) ?? [];
		return (numberWords(number)?.split(" ") ?? [number]).map((text, at, all) => ({
			text,
			pause: comma !== "" && at === all.length - 1,
		}));
	});
	// Single capitals in a row are one word, spelled.
	const words: { text: string; pause: boolean }[] = [];
	for (const part of parts) {
		const last = words.at(-1);
		if (/^[A-Z]$/.test(part.text) && last !== undefined && /^(?:[A-Z] )*[A-Z]$/.test(last.text) && !last.pause) {
			last.text += ` ${part.text}`;
			last.pause = part.pause;
		} else words.push({ ...part });
	}
	return words.map((word, at) => (at === words.length - 1 ? { ...word, pause: pauseAfter || word.pause } : word));
}

/** Each word's phonemes. From the end: how a small word is said depends on the sound that follows. */
function spoken(words: readonly Word[]): string[] {
	const phonemes: string[] = Array(words.length).fill("");
	let next: Next;
	for (let at = words.length - 1; at >= 0; at--) {
		const { text, pause } = words[at]!;
		if (pause) next = undefined;
		const before = at > 0 && !words[at - 1]!.pause ? words[at - 1]!.text.toLowerCase() : undefined;
		phonemes[at] = small(text, before, next) ?? sound(text, placeOf(text.toLowerCase(), before, next));
		next = { vowel: startsWithVowel(phonemes[at]!), word: text.toLowerCase() };
	}
	return phonemes;
}

function sound(text: string, place: Place | undefined): string {
	if (/^\/.*\/$|^(?:[A-Z] )*[A-Z]$/.test(text)) return reading(text);
	return pronounced(text, place);
}

/** The words that change with the one after them. */
function small(text: string, before: string | undefined, next: Next): string | undefined {
	switch (text.length > 1 && text === text.toUpperCase() ? "" : text.toLowerCase()) {
		case "a":
			// "A" alone is the letter: a reading writes a variable so.
			return next === undefined || (text === "A" && before !== undefined) ? undefined : "ɐ";
		case "an":
			return "ɐn";
		case "am":
			return next === undefined ? undefined : "ɐm";
		case "i":
			return "ˌI";
		case "the":
			return next?.vowel ? "ði" : "ðə";
		case "to":
			return next === undefined ? undefined : next.vowel ? "tʊ" : "tə";
		case "in":
			return next === undefined ? "ˈɪn" : "ɪn";
		case "used":
			// "we used to", but "is used to".
			return next?.word === "to" &&
				!/^(?:is|are|was|were|be|been|being|get|gets|got|not|and|or)$/.test(before ?? "is")
				? "jˈust"
				: pronounced(text);
		default:
			return undefined;
	}
}

const words = (list: string) => new Set(list.split(" "));
const DETERMINERS = words("a an the this these those my your his her its our their each every any some no another");
const BEFORE_NOUN = words("of in for with from per by on at one two three first second last next same new whose");
const BEFORE_VERB = words(
	"to i you we they who that will would can could shall should may might must do does did don't doesn't didn't won't " +
		"wouldn't can't cannot couldn't shouldn't let let's please never always",
);
const AFTER_VERB = words("it them him me us itself themselves");
const AFTER_LIVE = words("at on in with as under inside outside beside next there here only until alongside");
const BEFORE_PAST = words(
	"have has had having was were been be is are gets got i've we've you've they've already just",
);

/** Words whose likeliest place, when the neighbours say nothing, is not the dictionary's: "content is", "it lives". */
const USUALLY = new Map<string, Place>([
	["content", "noun"],
	["contents", "noun"],
	["minute", "noun"],
	["minutes", "noun"],
	["lives", "verb"],
	["implement", "verb"],
]);

/**
 * Where a word stands, from its neighbours: a noun after "the", a verb after "to" or before "the". A guess, needed for
 * the few hundred words that are said differently ("a record", "to record").
 */
function placeOf(word: string, before: string | undefined, next: Next): Place | undefined {
	if (before !== undefined) {
		if (DETERMINERS.has(before) || BEFORE_NOUN.has(before) || before.endsWith("'s")) return "noun";
		if (BEFORE_PAST.has(before)) return "past";
		if (BEFORE_VERB.has(before)) return "verb";
	}
	if (next === undefined) return USUALLY.get(word) ?? "end";
	if (word === "live" && AFTER_LIVE.has(next.word)) return "verb";
	if (DETERMINERS.has(next.word) || AFTER_VERB.has(next.word)) return "verb";
	return USUALLY.get(word);
}

/** What Kokoro reads of the text between two words: marks to pause at, and a space. */
function punctuation(between: string): string {
	const marks = between
		.replace(/\s[-–]+\s|--/g, " — ")
		.replace(/\.{3}/g, "…")
		.replace(/[^;:,.!?—…\s]/g, "")
		.replace(/\s*—\s*/g, "—")
		.replace(/\s+/g, " ");
	return /\s/.test(between) && !marks.includes(" ") ? `${marks} ` : marks;
}
