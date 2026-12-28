// Code read aloud: identifiers as their words, files, paths, flags and addresses in parts, and signs by what they mean
// where they stand. Each function answers a reading (`words.ts`): words, capitals to spell, and `/phonemes/`.
import { amountReading } from "./amounts.ts";
import { find, listed } from "./dictionary.ts";
import { eachDigit } from "./numbers.ts";
import { piecesOf } from "./words.ts";

/** Endings of file names, for telling "config.py" from the end of a sentence. */
export const EXTENSIONS = (
	"astro|bak|bash|bat|bin|cc|cfg|cjs|clj|cmd|conf|cpp|crt|css|csv|cts|c|dart|db|diff|dll|dylib|env|erl|exe|exs|ex|" +
	"fish|gguf|gif|go|gradle|graphql|gz|hcl|hpp|hs|html?|h|ico|ini|ipynb|jar|java|jl|jpe?g|jsonl|json|jsx|js|kts?|key|" +
	"lockb?|log|lua|map|mdx?|mjs|mod|mov|mp[34]|mts|nix|onnx|out|patch|pdf|pem|php|pkl|plist|png|proto|ps1|pyi?|rb|rs|" +
	"rst|safetensors|sass|scss|service|sh|sock|socket|sqlite|sql|sum|svelte|svg|swift|tar|tex|tf|tgz|tmp|toml|tsv|tsx|ts|" +
	"txt|vue|wasm|wav|webm|webp|whl|xml|ya?ml|zip|zsh"
)
	.split("|")
	.sort((a, b) => b.length - a.length)
	.join("|");

/** Extensions said as another word than their letters. */
const SAID_EXTENSIONS: { readonly [extension: string]: string } = {
	...{ bak: "back", conf: "/kˈɑnf/", jpeg: "/ʤˈApˌɛɡ/", jpg: "/ʤˈApˌɛɡ/", lockb: "lock B", pkl: "pickle", py: "pie" },
	...{ sock: "sock", tex: "tech", tmp: "temp", txt: "text", vue: "view", wav: "wave", webm: "web M", webp: "web P" },
	...{ whl: "wheel", dylib: "/dˈIlɪb/", plist: "P list" },
};

const SIGNS: { readonly [sign: string]: string } = {
	...{ "===": "triple equals", "!==": "not equals", "**=": "power equals", "...": "dot dot dot", "<=>": "spaceship" },
	...{ ">>>": "unsigned shift right", "<<=": "shift left equals", ">>=": "shift right equals" },
	...{ "??=": "nullish equals", "||=": "or equals", "&&=": "and equals", "..=": "dot dot equals" },
	...{ "==": "double equals", "!=": "not equals", "<=": "less than or equal to", ">=": "greater than or equal to" },
	...{ "=>": "arrow", "->": "arrow", "<-": "left arrow", "&&": "and", "||": "or", "++": "plus plus" },
	...{ "--": "minus minus", "+=": "plus equals", "-=": "minus equals", "*=": "times equals", "/=": "divide equals" },
	...{ "%=": "mod equals", "^=": "xor equals", "|=": "or equals", "&=": "and equals", "**": "to the power of" },
	...{ "//": "slash slash", "::": "colon colon", ":=": "colon equals", "..": "dot dot", "?.": "question dot" },
	...{ "??": "double question mark", "<<": "shift left", ">>": "shift right", "|>": "pipe", "<>": "not equals" },
	...{ "=": "equals", "<": "less than", ">": "greater than", "+": "plus", "-": "minus", "*": "times", "/": "slash" },
	...{ "%": "mod", "^": "xor", "~": "tilde", "!": "not", "?": "question mark", "&": "and", "|": "pipe", "@": "at" },
	...{ "#": "hash", $: "dollar", "\\": "backslash", ":": "colon", ".": "dot", "→": "to", "←": "from" },
	...{ "⇒": "implies", "≤": "less than or equal to", "≥": "greater than or equal to", "≠": "not equal to" },
	...{ "≈": "about", "×": "times", "±": "plus or minus", "∞": "infinity" },
};
const SIGN = Object.keys(SIGNS)
	.sort((a, b) => b.length - a.length)
	.map((sign) => RegExp.escape(sign))
	.join("|");

/** A sign that says something in prose too, standing alone. */
export function proseSign(text: string): string | undefined {
	return /^(?:[=<>→←⇒≤≥≠≈×±+&%]|[=!<>+*/-]=|=>|->|&&|\|\||\*\*)$/.test(text) ? SIGNS[text] : undefined;
}

const TOKENS = new RegExp(
	[
		String.raw`(?<url>(?:https?|ftp|wss?):\/\/[^\s'"\x60<>]+)`,
		String.raw`(?<path>(?:~|\.{1,2})?\/[\w.~@%+*\/-]*|[\w.@%+~-]+(?:\/[\w.@%+*~-]+)+\/?)`,
		String.raw`(?<file>(?:[\w-]+|(?<![\w.])(?=\.))(?:\.[\w-]+)*\.(?:${EXTENSIONS})(?![\w-]))`,
		String.raw`(?<flag>(?<![\w-])--?[A-Za-z][\w-]*)`,
		String.raw`(?<hex>0[xX][0-9A-Fa-f]+(?!\w))`,
		String.raw`(?<version>(?:v\d+(?:\.\d+)*|\d+(?:\.\d+){2,})(?:-[A-Za-z]+\.?\d*)?(?![\w.]))`,
		String.raw`(?<number>\d[\d_]*(?:\.\d+)?[A-Za-z%\u00b5\u03bc]*)`,
		`(?<string>"[^"]*"|'[^']*')`,
		String.raw`(?<word>[^\W\d]\w*(?:-[^\W\d]\w*)*)`,
		String.raw`(?<space>\s+)`,
		String.raw`(?<sign>${SIGN}|\S)`,
	].join("|"),
	"g",
);
const CLOSING: { readonly [open: string]: string } = { "(": ")", "[": "]", "{": "}" };

type Kind = "url" | "path" | "file" | "flag" | "hex" | "version" | "number" | "string" | "word" | "sign";
interface Token {
	readonly kind: Kind;
	readonly text: string;
	/** Whether a space comes before it, and after it. */
	readonly spaced: { readonly before: boolean; readonly after: boolean };
}

/** `code` as a short piece of it is read aloud. */
export function codeReading(code: string): string {
	const whole = code.trim();
	if (listed(whole) !== undefined) return whole;
	const tokens = tokensOf(whole);
	const words: string[] = [];
	for (let at = 0; at < tokens.length; at++) {
		const token = tokens[at]!;
		if (token.kind !== "sign") {
			words.push(tokenReading(token));
			continue;
		}
		const { said, skip } = signReading(tokens, at);
		if (token.text === "," && words.length > 0) words[words.length - 1] += ",";
		if (said !== "") words.push(said);
		at += skip;
	}
	return words.join(" ").replace(/,$/, "");
}

function tokensOf(code: string): Token[] {
	const all = [...code.matchAll(TOKENS)].map((match) => {
		const [kind] = Object.entries(match.groups!).find(([, text]) => text !== undefined)!;
		return { kind: kind as Kind | "space", text: match[0] };
	});
	return all.flatMap(({ kind, text }, at) =>
		kind === "space"
			? []
			: [{ kind, text, spaced: { before: all[at - 1]?.kind === "space", after: all[at + 1]?.kind === "space" } }],
	);
}

function tokenReading({ kind, text, spaced }: Token): string {
	switch (kind) {
		case "url":
			return addressReading(text);
		case "path":
			return text === "/" && spaced.before && spaced.after ? "divided by" : pathReading(text);
		case "file":
			return fileReading(text);
		case "flag":
			return flagReading(text);
		case "hex":
			return hexReading(text);
		case "version":
			return versionReading(text);
		case "number":
			return amountReading(text) ?? text.replaceAll("_", "").replace(/^(\d+)([A-Za-z]{2,})$/, "$1 $2");
		case "string":
			return text.length === 2 ? "empty string" : codeReading(text.slice(1, -1));
		default:
			return nameReading(text);
	}
}

/** What the sign at `at` says between its neighbours, and how many tokens after it it takes along. */
function signReading(tokens: readonly Token[], at: number): { readonly said: string; readonly skip: number } {
	const { text, spaced } = tokens[at]!;
	const before = tokens[at - 1];
	const after = tokens[at + 1];
	// Whether a value comes before it: then it joins two, as in "a * b"; else it marks one, as in "*args".
	const joins = before !== undefined && (before.kind !== "sign" || /[)\]}]/.test(before.text));
	const says = (said: string, skip = 0) => ({ said, skip });
	const closing = CLOSING[text];
	if (closing !== undefined) {
		if (after?.text === closing)
			return says(joins ? "" : text === "[" ? "empty list" : text === "{" ? "empty braces" : "", 1);
		// "f(x)", "list[int]"
		return says(joins && !spaced.before && text !== "{" ? "of" : "");
	}
	if (/^[)\]},;'"`]$/.test(text)) return says("");
	if (text === "<" && joins && !spaced.before && closesGeneric(tokens, at)) return says("of");
	// The end of "Vec<T>": nothing to say. "a > b" is spaced.
	if (/^>+$/.test(text) && joins && !spaced.before) return says("");
	if (text === "^" && !spaced.before && /^[23]$/.test(after?.text ?? ""))
		return says(after!.text === "2" ? "squared" : "cubed", 1);
	if (text === "|" && /^(?:\p{Lu}|null$|undefined$)/u.test(after?.text ?? "")) return says("or");
	if (text === "!" && joins && !spaced.before) return says("bang");
	if (!joins && /^(?:\*\*?|&)$/.test(text)) return says({ "*": "star", "**": "star star", "&": "ref" }[text]!);
	return says(SIGNS[text] ?? (listed(text) === undefined ? "" : text));
}

/** Whether the `<` at `from` opens type arguments: its `>` comes with only names and signs of types between. */
function closesGeneric(tokens: readonly Token[], from: number): boolean {
	for (const { kind, text } of tokens.slice(from + 1)) {
		if (/^>+$/.test(text)) return true;
		if (kind !== "word" && !/^(?:[,&'()<[\]|]|::)$/.test(text)) return false;
	}
	return false;
}

/** A name in its words: `useEffect`, `HF_HUB_OFFLINE`, `__init__`. */
export function nameReading(name: string): string {
	if (listed(name) !== undefined) return name;
	const [, magic] = /^__(\w+?)__$/.exec(name) ?? [];
	if (magic !== undefined) return `dunder ${nameReading(magic)}`;
	// A variable, not the article.
	if (/^a$/i.test(name)) return "/ˈA/";
	return name
		.split(/[_-]+/)
		.flatMap((part) => (listed(part) === undefined ? piecesOf(part) : [part]))
		.map((piece) => (/^\p{Lu}+$/u.test(piece) && piece.length <= 4 ? piece : piece.toLowerCase()))
		.join(" ");
}

/** `docker-compose.yaml`, `.env`, `__init__.py`. */
export function fileReading(name: string): string {
	const [stem = "", ...rest] = name.split(".");
	const extension = rest.pop();
	return [
		stem === "" ? "" : nameReading(stem),
		...rest.filter(Boolean).map((part) => `dot ${nameReading(part)}`),
		extension ? `dot ${extensionReading(extension)}` : "",
	]
		.filter(Boolean)
		.join(" ");
}

function extensionReading(extension: string): string {
	const lower = extension.toLowerCase();
	const said = SAID_EXTENSIONS[lower];
	if (said !== undefined) return said;
	if (!new RegExp(`^(?:${EXTENSIONS})$`).test(lower)) return nameReading(extension);
	if (listed(lower) !== undefined || (lower.length > 2 && find(lower, "checked") !== undefined) || lower === "go")
		return lower;
	return lower.length > 5 ? lower : [...lower.toUpperCase()].join(" ");
}

/** `~/.config/app/settings.json`, part by part. */
export function pathReading(path: string): string {
	if (/^\/+$/.test(path)) return "slash";
	return path
		.split("/")
		.map((part) => {
			if (part === "~") return "tilde";
			if (/^\.{1,2}$|^\*{1,2}$/.test(part))
				return [...part].map((sign) => (sign === "." ? "dot" : "star")).join(" ");
			return part.includes(".") ? fileReading(part) : nameReading(part);
		})
		.join(" slash ")
		.trim();
}

/** `https://docs.example.com/guide?q=1`: its host and path. */
export function addressReading(address: string): string {
	const [, host = "", port, path = ""] =
		/^(?:[a-z]+:\/\/)?(?:[^@/]+@)?([^/?#:]*)(?::(\d+))?([^?#]*)/.exec(address) ?? [];
	const names = host.split(".").filter(Boolean);
	const said = names.map((name, at) => {
		const end = at === names.length - 1;
		if (name === "www" || (end && at > 0 && name.length === 2)) return [...name.toUpperCase()].join(" ");
		return nameReading(name);
	});
	return [
		said.join(" dot "),
		port === undefined ? "" : `colon ${port}`,
		path.replace(/^\/|\/$/g, "") === "" ? "" : `slash ${pathReading(path.replace(/^\/|\/$/g, ""))}`,
	]
		.filter(Boolean)
		.join(" ");
}

/** `v2.3.1`, `3.13-beta.2`, and an IP address digit by digit. */
export function versionReading(version: string): string {
	const [, v = "", numbers = "", tag, build = ""] = /^(v?)([\d.]+)(?:-([A-Za-z]+)\.?(\d*))?$/.exec(version) ?? [];
	const parts = numbers.split(".");
	if (v === "" && parts.length === 4) return parts.map(eachDigit).join(" dot ");
	const said = parts.map((part) => (/^0\d/.test(part) ? eachDigit(part) : part)).join(" point ");
	return [v === "" ? "" : "version", said, tag === undefined ? "" : nameReading(tag), build].filter(Boolean).join(" ");
}

/** `--dry-run`, `-rf`, `--port=8080`. */
export function flagReading(flag: string): string {
	const [, dashes = "", name = "", value] = /^(--?)([^=]*)(?:=(.*))?$/.exec(flag) ?? [];
	const letters = dashes === "-" && name.length <= 3 && (name.length < 3 || find(name, "checked") === undefined);
	return [
		dashes === "--" ? "dash dash" : "dash",
		letters ? [...name.toUpperCase()].join(" ") : nameReading(name),
		value === undefined ? "" : `equals ${codeReading(value)}`,
	]
		.filter(Boolean)
		.join(" ");
}

export function hexReading(hex: string): string {
	return `hex ${[...hex.slice(2).toUpperCase()].join(" ")}`;
}
