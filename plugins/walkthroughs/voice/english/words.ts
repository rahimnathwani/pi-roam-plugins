// One word, said: by the list of technical words, by the dictionary, with an ending, in its pieces, or as a guess. Every
// word in Latin letters gets phonemes, and so do Greek letters by their names; other scripts get none. Follows misaki's `Lexicon` (Apache-2.0), without its tagger.
import { type Entry, find, listed, type Place } from "./dictionary.ts";
import { numberWords } from "./numbers.ts";
import { emphasized, joined, unswallowed, withEd, withIng, withS } from "./phonemes.ts";
import { guessed, PREFIXES, spelled } from "./spelling.ts";

/** Pieces of a name: `getUserById`, `HTTPServer`, `int64`. */
const PIECES = /\p{Script=Greek}|\p{Lu}+(?=\p{Lu}\p{Ll})|\p{Lu}?\p{Ll}+|\p{Lu}+|\d+/gu;

/** Capitals of two letters that are words nevertheless, as SQL has them; others ("US", "AI") are spelled. */
const SHORT_CAPITALS = new Set(["AS", "AT", "BY", "DO", "IF", "IN", "IS", "NO", "OF", "ON", "OR", "SO", "TO", "UP"]);

export function piecesOf(name: string): string[] {
	return name.match(PIECES) ?? [];
}

/** The phonemes of `word`: letters and digits in any case, with hyphens and apostrophes. `place`: where it stands. */
export function pronounced(word: string, place?: Place): string {
	const plain = word.normalize("NFKC").replaceAll("’", "'");
	const known = fromList(plain) ?? fromDictionary(plain, place);
	if (known !== undefined) return known;
	const [, owner] = /^(.+?)(?:'s|s')$/.exec(plain) ?? [];
	if (owner !== undefined) return withS(pronounced(owner, "noun"));
	const parts = plain.split(/[-']+/).filter(Boolean);
	if (parts.length > 1)
		return joined(parts.map((part, at) => (at === 0 ? PREFIXES[part.toLowerCase()] : undefined) ?? pronounced(part)));
	const pieces = piecesOf(plain.normalize("NFD").replace(/\p{M}/gu, ""));
	if (pieces.length > 1) return pieces.map((piece) => pronounced(piece)).join(" ");
	const [piece = ""] = pieces;
	if (/^\d/.test(piece)) return reading(numberWords(piece) ?? "");
	// Capitals that are no word are an acronym.
	if (/^\p{Lu}+$/u.test(piece)) return spelled(piece);
	return /[aeiouy].*[^sui]s$/i.test(piece) ? withS(pronounced(piece.slice(0, -1))) : guessed(piece.toLowerCase());
}

/** What a word's reading says: words, runs of single capitals spelled together, and `/phonemes/` as they are. */
export function reading(text: string): string {
	return (text.match(/(?:\b[A-Z]\b ?)+|\S+/g) ?? [])
		.map((part) => {
			if (part.startsWith("/")) return part.slice(1, -1);
			return /^(?:[A-Z] ?)+$/.test(part) ? spelled(part.replaceAll(" ", "")) : pronounced(part);
		})
		.join(" ");
}

function fromList(word: string): string | undefined {
	const said = listed(word);
	// A word may be said as itself, spelled ("npm = NPM").
	if (said !== undefined) return said.toLowerCase() === word.toLowerCase() ? spelled(word) : reading(said);
	const [, stem] = /^(..+?)(?:'?s|es)$/.exec(word) ?? [];
	const plural = stem === undefined ? undefined : listed(stem);
	return plural === undefined || find(word, "checked") ? undefined : withS(reading(plural));
}

function fromDictionary(word: string, place: Place | undefined): string | undefined {
	if (word.length > 1 && word === word.toUpperCase() && /\p{Lu}/u.test(word)) return capitals(word);
	const said = asEntry(find(word), place, word) ?? withEnding(word, place);
	return said !== undefined && word !== word.toLowerCase() ? unswallowed(said) : said;
}

/** A word in capitals, as in "SELECT", said with stress; `undefined` for an acronym. */
function capitals(word: string): string | undefined {
	const exact = find(word);
	if (exact?.places.noun === "") return spelled(word);
	if (word.length === 2 && !SHORT_CAPITALS.has(word) && word !== "OK") return undefined;
	const said = exact?.usual ?? (word.length > 4 ? withEnding(word.toLowerCase(), undefined) : undefined);
	return said === undefined ? undefined : emphasized(said);
}

function asEntry(entry: Entry | undefined, place: Place | undefined, word: string): string | undefined {
	if (entry === undefined) return undefined;
	const { places } = entry;
	// What follows "the" may be an adjective as well: "a deliberate rule".
	const described = place === "noun" && word.endsWith("ate") ? places.adjective : undefined;
	const said = place === undefined ? undefined : (places[place] ?? described);
	return said === "" ? spelled(word) : (said ?? entry.usual);
}

/** `word` as a known one with -s, -ed or -ing. */
function withEnding(word: string, place: Place | undefined): string | undefined {
	for (const [ending, stems] of endingsOf(word.toLowerCase()))
		for (const stem of stems) {
			const said = asEntry(find(stem), place, stem);
			if (said !== undefined) return ending(said);
		}
	return undefined;
}

function* endingsOf(word: string): Generator<[ending: (stem: string) => string, stems: string[]]> {
	const cut = (letters: number) => word.slice(0, -letters);
	if (word.endsWith("'s")) yield [withS, [cut(2)]];
	else if (/[^s]s$/.test(word) && word.length > 2) {
		yield [withS, [cut(1)]];
		if (/[^i]es$/.test(word) && word.length > 4) yield [withS, [cut(2)]];
		if (/ies$/.test(word) && word.length > 4) yield [withS, [`${cut(3)}y`]];
	}
	if (/[^d]d$/.test(word) && word.length > 3) {
		yield [withEd, [cut(1)]];
		if (/[^e]ed$/.test(word) && word.length > 4) yield [withEd, [cut(2)]];
		if (/ied$/.test(word) && word.length > 4) yield [withEd, [`${cut(3)}y`]];
		if (/([bcdgklmnprstvz])\1ed$/.test(word)) yield [withEd, [cut(3)]];
	}
	if (/ier$/.test(word)) yield [(stem) => `${stem}əɹ`, [`${cut(3)}y`]];
	if (/iest$/.test(word)) yield [(stem) => `${stem}ɪst`, [`${cut(4)}y`]];
	if (/ing$/.test(word) && word.length > 4) {
		yield [withIng, word.length > 5 ? [cut(3), `${cut(3)}e`] : [`${cut(3)}e`]];
		if (/(?:([bcdgklmnprstvxz])\1|ck)ing$/.test(word)) yield [withIng, [cut(4)]];
	}
}
