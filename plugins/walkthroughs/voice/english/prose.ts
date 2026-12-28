// Narration into what is said: its code spans read as code, and in its prose the few things people don't say as they
// are written: amounts with units, versions, O(n), addresses, paths and flags. Everything else stays the word it is.
import { AMOUNT_WITH_UNIT, amountReading } from "./amounts.ts";
import {
	addressReading,
	codeReading,
	EXTENSIONS,
	fileReading,
	flagReading,
	hexReading,
	nameReading,
	pathReading,
	proseSign,
	versionReading,
} from "./code.ts";
import { find, listed } from "./dictionary.ts";
import { numberWords } from "./numbers.ts";

/** A stretch of the narration's text, from `start` to `end`. */
export interface Range {
	readonly start: number;
	readonly end: number;
}

/** A stretch said as one, and its reading (`words.ts`). Between two of them there is only punctuation and space. */
export interface Said extends Range {
	readonly reading: string;
}

/** What is followed by a version: "Python 3.13" is not three point one three. */
const VERSIONED =
	"Python|Node|Java|Ruby|Go|Rust|PHP|Swift|Kotlin|Scala|Elixir|Lua|TypeScript|React|Vue|Angular|Svelte|Django|Rails|" +
	"macOS|iOS|Android|Ubuntu|Debian|Fedora|Windows|Linux|Postgres|PostgreSQL|MySQL|Redis|SQLite|Kubernetes|Docker|CUDA|" +
	"HTTP|TLS|OAuth|Unicode|Tailwind|Llama|GPT|Claude|Gemini|Qwen|Mistral|Sonnet|Opus|Haiku|Fable|Kokoro|PyTorch|Roam|" +
	"version|release|Version|Release";

/** What goes over spaces; the rest is read a word at a time. */
const PHRASES = new RegExp(
	[
		String.raw`(?<order>(?<!\w)[OΘΩ]\((?:[^()]|\([^()]*\))+\))`,
		String.raw`(?<amount>(?<![\w.])${AMOUNT_WITH_UNIT})`,
		String.raw`(?<=\b(?:${VERSIONED}) )(?<version>\d+\.\d+)(?![\w.])`,
	].join("|"),
	"g",
);

const OPENING = "([{\"'“‘«";
const CLOSING = ".,;:!?)]}\"'”’»…";

/** What `text` says, in order: `code` are its code spans. */
export function saidIn(text: string, code: readonly Range[]): Said[] {
	const said: Said[] = [];
	let at = 0;
	for (const { start, end } of code) {
		said.push(...prose(text, { start: at, end: start }));
		// An ending stuck to the code goes with it: "`struct`s".
		const [ending = ""] = /^(?:'s|’s|es|s)(?!\w)/.exec(text.slice(end)) ?? [];
		const reading = codeReading(text.slice(start, end));
		if (reading !== "") said.push({ start, end: end + ending.length, reading: withEnding(reading, ending) });
		at = end + ending.length;
	}
	return [...said, ...prose(text, { start: at, end: text.length })];
}

/** `reading` with the -s of "`struct`s" on its last word. */
function withEnding(reading: string, ending: string): string {
	return ending === "" ? reading : `${reading}'s`;
}

function prose(text: string, { start, end }: Range): Said[] {
	const said: Said[] = [];
	let at = start;
	// Matched in the whole text, for what stands around a phrase.
	for (const match of text.slice(0, end).matchAll(PHRASES)) {
		if (match.index < at) continue;
		const { order, amount, version } = match.groups!;
		said.push(...words(text, { start: at, end: match.index }));
		at = match.index + match[0].length;
		const reading = order ? orderReading(order) : version ? versionReading(version) : amountReading(amount!)!;
		said.push({ start: match.index, end: at, reading });
	}
	return [...said, ...words(text, { start: at, end })];
}

function words(text: string, range: Range): Said[] {
	return [...text.slice(range.start, range.end).matchAll(/\S+/g)].flatMap((match) => {
		let start = range.start + match.index;
		let end = start + match[0].length;
		while (start < end && OPENING.includes(text[start]!)) start++;
		// A known abbreviation keeps its dot, a call its brackets.
		while (end > start && CLOSING.includes(text[end - 1]!) && !belongs(text.slice(start, end))) end--;
		const reading = wordReading(text.slice(start, end));
		return reading === "" ? [] : [{ start, end, reading }];
	});
}

function belongs(word: string): boolean {
	if (word.endsWith(")")) return word.split("(").length >= word.split(")").length;
	return word.endsWith(".") && (listed(word) !== undefined || (word.length < 7 && find(word) !== undefined));
}

const FILE = new RegExp(String.raw`^\.?[\w-]+(?:\.[\w-]+)*\.(?:${EXTENSIONS})$|^\.[A-Za-z][\w.-]*$`);
const ADDRESS =
	/^(?:https?|ftp|wss?):\/\/\S+$|^(?:[\w-]+\.)+(?:com|org|net|io|dev|ai|app|co|sh|me|edu|gov|uk|de|cloud|page)(?::\d+)?(?:\/\S*)?$|^localhost:\d+\S*$/;

/** A sign stuck to a number: "-1", "<5", ">=10%". */
const SIGNED = /^([-−+=<>≤≥≠±]|[<>!=]=)([$£€]?\.?\d.*)$/;
/** "10^6", "n²", "5×10⁻³". */
const POWER = /^(?:(\d[\d.,]*)[×·*])?(\d[\d.,]*|\p{L})(?:\^\(?([-−]?\w+)\)?|([⁻⁰¹²³⁴-⁹ⁿ]+))$/u;

/** The reading of one word of prose, without the punctuation around it. */
function wordReading(word: string): string {
	if (word === "" || listed(word) !== undefined || find(word) !== undefined) return word;
	if (ADDRESS.test(word)) return addressReading(word);
	const [, name, host] = /^([\w.+-]+)@([\w-]+(?:\.[\w-]+)+)$/.exec(word) ?? [];
	if (name !== undefined && host !== undefined)
		return `${name.split(".").map(nameReading).join(" dot ")} at ${addressReading(host)}`;
	const [, sign, number] = SIGNED.exec(word) ?? [];
	if (sign !== undefined && number !== undefined)
		return `${/[-−]/.test(sign) ? "minus" : proseSign(sign)} ${wordReading(number)}`;
	const [, factor, base, power, raised] = POWER.exec(word) ?? [];
	if (base !== undefined)
		return `${factor === undefined ? "" : `${factor} times `}${base.toUpperCase()} ${powerReading(power ?? raised!)}`;
	if (/^v\d+(?:\.\d+)*(?:-[A-Za-z]+\.?\d*)?$|^\d+(?:\.\d+){2,}(?:-[A-Za-z]+\.?\d*)?$/.test(word))
		return versionReading(word);
	const amount = amountReading(word);
	if (amount !== undefined) return amount;
	if (/^#\d+$/.test(word)) return `number ${word.slice(1)}`;
	if (/^0[xX][0-9A-Fa-f]+$/.test(word)) return hexReading(word);
	if (FILE.test(word)) return fileReading(word);
	if (/^--?[A-Za-z][\w-]*(?:=\S+)?$/.test(word)) return flagReading(word);
	if (/^[\w.~@%+*/-]+$/.test(word) && word.includes("/")) return slashed(word);
	if (/^[A-Za-z_]\w*(?:\.[A-Za-z_]\w*)+(?:\(\))?$|^[A-Za-z_]\w*\(.*\)$|^[A-Za-z_][\w.-]*=\S+$/.test(word))
		return codeReading(word);
	if (/^[A-Za-z]+(?:_[A-Za-z0-9]+)+$|^__\w+__$/.test(word)) return nameReading(word);
	if (/^[~≈]\d/.test(word)) return `about ${word.slice(1)}`;
	if (/^\d{4}-\d\d-\d\d$/.test(word)) return word.replace(/-0?/g, " ");
	const range = word.replace(/(\d%?)[-–](?=\d)/g, "$1 to ").replace(/(\d)[:/](?=\d)/g, "$1 ");
	if (range !== word) return range;
	const alone = proseSign(word);
	if (alone !== undefined) return alone;
	// Dashes and the like, which only pause. What joins words doesn't show: "client→server".
	return word
		.replace(/[^\p{L}\p{N}'’.,$£€%+&#-]+/gu, " ")
		.replace(/^[-.,#+&]+|[-.,#]+$|(?<!\d)[.,](?!\d)|(?<=\D)\.(?=\D)/g, " ")
		.replaceAll("&", " and ")
		.trim();
}

/** `src/server.ts` is a path; "and/or" and "TCP/IP" are their sides. */
function slashed(word: string): string {
	const isPath = /^(?:~|\.{1,2})?\/|\/$|\/.*\//.test(word) || FILE.test(word.split("/").at(-1)!);
	return isPath ? pathReading(word) : word.split("/").map(wordReading).join(" ");
}

/** What stands above the line: "squared", "to the sixth", "to the minus 3", "to the N". */
function powerReading(written: string): string {
	const [, minus, power = ""] = /^([-−]?)(.*)$/.exec(written.normalize("NFKC"))!;
	if (minus !== "") return `to the minus ${power.toUpperCase()}`;
	if (power === "2") return "squared";
	if (power === "3") return "cubed";
	return `to the ${numberWords(`${power}th`) ?? power.toUpperCase()}`;
}

const GROWTH: { readonly [sign: string]: string } = {
	...{ "²": "squared", "³": "cubed", "√": "square root of", sqrt: "square root of", log: "log", lg: "log", ln: "log" },
	...{ "*": "times", "·": "times", "×": "times", "+": "plus", "-": "minus", "/": "over", "!": "factorial" },
};

/** `O(n log n)`: "order n log n", which is as common in speech as "big O of" and easier to hear. */
function orderReading(written: string): string {
	const head = { O: "order", Θ: "theta of", Ω: "omega of" }[written[0]!]!;
	const parts = written.slice(2, -1).matchAll(/\^\s*\(?(\w+)\)?|sqrt|log|lg|ln|\d+|[A-Za-z]+|[²³√*·×+\-/!]/g);
	const said = [...parts].map(([part, power]) => {
		if (power !== undefined) return powerReading(power);
		if (GROWTH[part] !== undefined) return GROWTH[part];
		// Variables, letter by letter: "O(nm)".
		return part.length <= 2 && /[a-z]/i.test(part) ? [...part.toUpperCase()].join(" ") : part;
	});
	return [head, ...said].join(" ");
}
