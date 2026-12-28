// A guess at a word no dictionary has, from its spelling: the likeliest split into words, endings, syllables sounded out
// and letters spelled. Enough to recognize a name by: "lockfile", "formatter", "zustand", "fzf".
import { find, listed } from "./dictionary.ts";
import { emphasized, leading, sayable, subdued, withEd, withS } from "./phonemes.ts";

/** Beginnings that are said the same before any word: "re-run", "unset". */
export const PREFIXES: { readonly [prefix: string]: string } = {
	un: "ˌʌn",
	re: "ɹˌi",
	de: "dˌi",
	pre: "pɹˌi",
	non: "nˌɑn",
	sub: "sˌʌb",
	dis: "dˌɪs",
	mis: "mˌɪs",
	co: "kˌO",
};

const SUFFIXES: { readonly [suffix: string]: (stem: string) => string } = {
	s: withS,
	es: withS,
	ed: withEd,
	...Object.fromEntries(
		Object.entries({
			ing: "ɪŋ",
			ings: "ɪŋz",
			er: "əɹ",
			ers: "əɹz",
			able: "əbᵊl",
			ible: "əbᵊl",
			ability: "əbˈɪləTi",
			ize: "ˌIz",
			izes: "ˌIzᵻz",
			ized: "ˌIzd",
			izing: "ˌIzɪŋ",
			izer: "ˌIzəɹ",
			izers: "ˌIzəɹz",
			ization: "əzˈAʃən",
			ify: "əfˌI",
			ified: "əfˌId",
			less: "ləs",
			ness: "nəs",
			ful: "fəl",
			ment: "mənt",
			ments: "mənts",
			ly: "li",
			y: "i",
			ish: "ɪʃ",
			ism: "ɪzəm",
			ist: "ɪst",
			ists: "ɪsts",
		}).map(([suffix, phonemes]) => [suffix, (stem: string) => stem + phonemes]),
	),
};

/** Two letters that are a word of their own inside a longer one ("setup", "login"); others are more likely letters. */
const SHORT_WORDS = new Set("up in on go do to me my by no so we it at as or of if an be he us ok".split(" "));

type Part =
	| { readonly kind: "word" | "prefix" | "sounded" | "letter"; readonly phonemes: string }
	| { readonly kind: "suffix"; readonly added: (stem: string) => string; readonly stressed: boolean };

interface Split {
	readonly cost: number;
	readonly parts: readonly Part[];
}

/** The names of the letters and digits of `text`, the last one stressed: "SQL" as letters. */
export function spelled(text: string): string {
	const names = [...text].flatMap((letter) => find(letter.toUpperCase(), "checked")?.usual ?? []);
	return names.map((name, at) => (at === names.length - 1 ? leading(name) : subdued(name))).join("");
}

/** No word is longer, and the time to guess grows with more than the square of the length. */
const GUESSED_MAX = 40;

/** The likeliest phonemes of `word`, lower case letters only. */
export function guessed(word: string): string {
	if (!/[aeiouy]/.test(word) || word.length > GUESSED_MAX) return spelled(word);
	// The cheapest way to say each beginning of the word, built from the shorter ones.
	const splits: (Split | undefined)[] = [{ cost: 0, parts: [] }];
	for (let end = 1; end <= word.length; end++)
		for (let start = 0; start < end; start++) {
			const before = splits[start];
			if (before === undefined) continue;
			for (const [cost, part] of partsAt(word, start, end)) {
				const total = before.cost + cost;
				if (total < (splits[end]?.cost ?? Infinity)) splits[end] = { cost: total, parts: [...before.parts, part] };
			}
		}
	const parts = splits[word.length]?.parts;
	return parts === undefined ? spelled(word) : assembled(parts);
}

/** The ways to say `word` from `start` to `end`, each with its cost: fewer, surer parts win. */
function* partsAt(word: string, start: number, end: number): Generator<[cost: number, part: Part]> {
	const text = word.slice(start, end);
	const first = start === 0;
	const last = end === word.length;
	if (first && !last && PREFIXES[text] !== undefined) yield [0.8, { kind: "prefix", phonemes: PREFIXES[text] }];
	if (!first && last) {
		// A consonant doubled before the ending: "plug-g-able".
		const doubled = text.length > 2 && text[0] === word[start - 1] && /^[^aeiouy][aeiouy]/.test(text);
		const suffix = Object.hasOwn(SUFFIXES, text) ? text : doubled ? text.slice(1) : "";
		if (Object.hasOwn(SUFFIXES, suffix))
			yield [0.6, { kind: "suffix", added: SUFFIXES[suffix]!, stressed: SUFFIXES[suffix]!("").includes("ˈ") }];
	}
	const trust = text.length > 3 ? "any" : "checked";
	if (text.length >= 3 || SHORT_WORDS.has(text)) {
		const whole = find(text, trust)?.usual;
		if (whole) yield [text.length > 2 ? 1 : 1.5, { kind: "word", phonemes: whole }];
		else if (!last && /[aeiouy]/.test(word[end]!)) {
			// A silent e dropped before the ending: "serializ-able".
			const stem = find(`${text}e`, trust)?.usual;
			if (stem) yield [1.2, { kind: "word", phonemes: stem }];
		}
	}
	const value = text.length >= 3 ? listed(text) : undefined;
	if (value?.startsWith("/")) yield [1, { kind: "word", phonemes: value.slice(1, -1) }];
	if (text.length === 1) yield [1.3, { kind: "letter", phonemes: spelled(text) }];
	else {
		const phonemes = soundedOut(text);
		// The longer the stretch, the likelier that it is a word and a half.
		if (phonemes !== undefined) yield [1.8 + 0.12 * text.length, { kind: "sounded", phonemes }];
	}
}

/** One word of `parts`: a suffix that carries the stress keeps it ("-ability"), else the first real part does. */
function assembled(parts: readonly Part[]): string {
	const allLetters = parts.every(({ kind }) => kind === "letter");
	const main = parts.some((part) => part.kind === "suffix" && part.stressed)
		? -1
		: allLetters
			? parts.length - 1
			: Math.max(
					0,
					parts.findIndex(({ kind }) => kind !== "prefix" && kind !== "suffix"),
				);
	return parts.reduce((word, part, at) => {
		if (part.kind === "suffix") return part.added(word);
		return word + (at === main ? leading(part.phonemes) : subdued(part.phonemes));
	}, "");
}

/** What a spelling sounds like, longer spellings first. */
const SOUNDS: readonly (readonly [spelling: string, phonemes: string])[] = Object.entries({
	...{ tion: "ʃən", sion: "ʒən", ture: "ʧəɹ", ough: "O", augh: "ɔ", eigh: "A", igh: "I", tch: "ʧ", dge: "ʤ" },
	...{ sch: "sk", chr: "kɹ", que: "k", ch: "ʧ", sh: "ʃ", th: "θ", ph: "f", ck: "k", ng: "ŋ", qu: "kw", qw: "kw" },
	...{ wh: "w", gh: "ɡ", ee: "i", ea: "i", oo: "u", ou: "W", ow: "O", oa: "O", ai: "A", ay: "A", ei: "A", ey: "A" },
	...{ oi: "Y", oy: "Y", au: "ɔ", aw: "ɔ", ue: "u", ew: "ju", ie: "i", ar: "ɑɹ", er: "əɹ", ir: "ɜɹ", ur: "ɜɹ" },
	...{ or: "ɔɹ", a: "æ", b: "b", c: "k", d: "d", e: "ɛ", f: "f", g: "ɡ", h: "h", i: "ɪ", j: "ʤ", k: "k", l: "l" },
	...{
		m: "m",
		n: "n",
		o: "ɑ",
		p: "p",
		q: "k",
		r: "ɹ",
		s: "s",
		t: "t",
		u: "ʌ",
		v: "v",
		w: "w",
		x: "ks",
		y: "ɪ",
		z: "z",
	},
}).sort(([a], [b]) => b.length - a.length);
const LONG: { readonly [vowel: string]: string } = { a: "A", e: "i", i: "I", o: "O", u: "u", y: "I" };
const FINAL: { readonly [vowel: string]: string } = { a: "ə", e: "i", i: "i", o: "O", u: "u", y: "i" };
const ONSETS =
	/^(?:[^aeiouy]?|[bcfgkps]l|[bcdfgkptw]r|[dkstq]w|[cgkpstwz]h|[gks]n|s[cklmptv]|ps|qu|sch|scr|shr|sph|spl|spr|squ|str|thr)$/;

/** `text` by the rules of English spelling; `undefined` when nobody would say it as a syllable. */
function soundedOut(text: string): string | undefined {
	const onset = /^[^aeiouy]*/.exec(text)![0];
	if (onset.length === text.length || !ONSETS.test(onset)) return undefined;
	if (/[^aeiouy]{4}/.test(text.replace(/[cst]h|ng/g, "x"))) return undefined;
	const sounds: string[] = [];
	for (let at = 0; at < text.length; ) {
		const rest = text.slice(at);
		const letter = text[at]!;
		if (rest === "e" && at > 0) {
			// A last silent e makes the vowel before one consonant long: "vite", "kube".
			if (/(?:^|[^aeiouy])[aeiouy][^aeiouy]e$/.test(text)) sounds[at - 2] = LONG[text[at - 2]!]!;
			break;
		}
		if (rest === "le" && at > 0 && /[^aeiouy]/.test(text[at - 1]!)) {
			sounds[at] = "ᵊl";
			break;
		}
		const [spelling, usual] = SOUNDS.find(([spelling]) => rest.startsWith(spelling)) ?? [letter, ""];
		sounds[at] = spelling.length > 1 ? usual : single(text, at, usual);
		at += spelling.length;
	}
	const phonemes = sounds.join("");
	return sayable(phonemes) ? emphasized(phonemes.replace(/^([^AIOWYaiuæɑɔəɛɜɪʊʌᵻ]*)ə(ɹ?)/, stressedSchwa)) : undefined;
}

/** A schwa is never stressed: the first vowel becomes the one of "fur" or "cup". */
const stressedSchwa = (_: string, before: string, r: string) => `${before}${r === "" ? "ʌ" : "ɜɹ"}`;

/** The sound of the one letter of `text` at `at`, where its neighbours change it. */
function single(text: string, at: number, usual: string): string {
	const letter = text[at]!;
	const next = text[at + 1];
	if (at === 0 && letter === "y") return "j";
	if (at === 0 && letter === "x") return "z";
	if (/[cg]/.test(letter) && next !== undefined && /[eiy]/.test(next)) return letter === "c" ? "s" : "ʤ";
	if (at > 0 && next === undefined && Object.hasOwn(FINAL, letter)) return FINAL[letter]!;
	// A doubled consonant is one sound.
	return at > 0 && letter === text[at - 1] && !/[aeiouy]/.test(letter) ? "" : usual;
}
