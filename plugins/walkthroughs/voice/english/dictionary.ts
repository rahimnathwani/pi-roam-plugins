// The words the voice knows: misaki's American dictionary (`tools/build-dictionary.ts` writes the file), and the list of
// technical words beside it.
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";

/** Where in a sentence a word stands, when that changes how it is said: "a record", "to record". */
export type Place = "noun" | "verb" | "adjective" | "adverb" | "past" | "end";

/** How a word is said: its usual phonemes, and others by its place. `""` for a noun that is spelled out ("IT"). */
export interface Entry {
	readonly usual: string;
	readonly places: { readonly [place in Place]?: string };
}

/** How sure the dictionary is of a word: `checked` ones only, or `any`. Short words that are not checked are doubtful. */
export type Trust = "checked" | "any";

interface Dictionary {
	readonly checked: ReadonlyMap<string, string>;
	readonly others: ReadonlyMap<string, string>;
}

/** The technical words: `exact` ones as written, the rest in any case. */
interface WordList {
	readonly exact: ReadonlyMap<string, string>;
	readonly any: ReadonlyMap<string, string>;
}

let dictionary: Dictionary | undefined;
let wordList: WordList | undefined;

/** `word` as the dictionary has it, or in lower case, or with a capital. */
export function find(word: string, trust: Trust = "any"): Entry | undefined {
	dictionary ??= readDictionary();
	const { checked, others } = dictionary;
	const lower = word.toLowerCase();
	const spellings = [word, lower, lower.slice(0, 1).toUpperCase() + lower.slice(1)];
	for (const words of trust === "any" ? [checked, others] : [checked])
		for (const spelling of spellings) {
			const line = words.get(spelling);
			if (line !== undefined) return entryOf(line);
		}
	return undefined;
}

/** What the word list says to say for `word`: words, or `/phonemes/`. */
export function listed(word: string): string | undefined {
	wordList ??= readWordList();
	const { exact, any } = wordList;
	return exact.get(word) ?? any.get(word.toLowerCase());
}

function entryOf(line: string): Entry {
	const [usual = "", ...others] = line.split("\t");
	return { usual, places: Object.fromEntries(others.map((other) => other.split("=") as [Place, string])) };
}

function readDictionary(): Dictionary {
	const text = gunzipSync(readFileSync(new URL("dictionary.tsv.gz", import.meta.url))).toString("utf8");
	const [checked = "", others = ""] = text.split("\n\n");
	return { checked: linesOf(checked), others: linesOf(others) };
}

/** Each word's line without the word. Lines are split when a word is looked up: few of them ever are. */
function linesOf(text: string): Map<string, string> {
	return new Map(
		text.split("\n").map((line) => {
			const tab = line.indexOf("\t");
			return [line.slice(0, tab), line.slice(tab + 1)];
		}),
	);
}

function readWordList(): WordList {
	const any = new Map<string, string>();
	const exact = new Map<string, string>();
	let section = any;
	for (const line of readFileSync(new URL("words.txt", import.meta.url), "utf8").split("\n")) {
		if (line === "[exact case]") section = exact;
		const [, word, said] = /^([^#\s][^=]*?) = (.+)$/.exec(line) ?? [];
		if (word !== undefined && said !== undefined) section.set(section === exact ? word : word.toLowerCase(), said);
	}
	return { exact, any };
}
