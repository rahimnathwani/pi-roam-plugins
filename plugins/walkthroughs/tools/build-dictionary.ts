// Writes `voice/english/dictionary.tsv.gz` from misaki's American dictionaries (Apache-2.0), fetched at a fixed commit
// and checked by their hashes: `node tools/build-dictionary.ts`.
//
// A line is a word and its phonemes, then what it is said as in other places (`verb=…`), tab-separated. misaki's hand
// checked words come first; after an empty line, the ones it is less sure of.
import { createHash } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { gzipSync } from "node:zlib";

const SOURCE = "https://raw.githubusercontent.com/hexgrad/misaki/fba1236595f2d2bf21d414ba6e57d25256afada3/misaki/data/";
const GOLD = "dc414872a49a28ae6c141463d502fd945f3b2fde040484fdc47d00cc4612686f";
const SILVER = "de8f67be911bb6c659187b4a65fd966b6a30e56350e0f790d763210b053ac475";

/** misaki's name of a place in a sentence, and ours. Its `None` is the end of a clause. */
const PLACES = { NOUN: "noun", VERB: "verb", ADJ: "adjective", ADV: "adverb", VBD: "past", None: "end" } as const;

type Phonemes = string | ({ DEFAULT: string } & { [place in keyof typeof PLACES]?: string | null });

async function dictionary(file: string, sha256: string): Promise<Record<string, Phonemes>> {
	const response = await fetch(SOURCE + file);
	if (!response.ok) throw new Error(`${file}: ${response.status}`);
	const bytes = Buffer.from(await response.arrayBuffer());
	const found = createHash("sha256").update(bytes).digest("hex");
	if (found !== sha256) throw new Error(`${file} changed: ${found}`);
	return JSON.parse(bytes.toString("utf8"));
}

/** As Kokoro 1.0 writes a flapped t and a glottal stop. */
const written = (phonemes: string) => phonemes.replaceAll("ɾ", "T").replaceAll("ʔ", "t");

function line(word: string, phonemes: Phonemes): string {
	if (typeof phonemes === "string") return `${word}\t${written(phonemes)}`;
	const usual = written(phonemes.DEFAULT);
	const others = Object.entries(PLACES).flatMap(([theirs, ours]) => {
		const said = phonemes[theirs as keyof typeof PLACES];
		// A noun without phonemes is spelled out: "IT", "WHO".
		if (said === null) return [`${ours}=`];
		return said === undefined || written(said) === usual ? [] : [`${ours}=${written(said)}`];
	});
	return [word, usual, ...others].join("\t");
}

const [gold, silver] = await Promise.all([dictionary("us_gold.json", GOLD), dictionary("us_silver.json", SILVER)]);
const lines = [
	...Object.entries(gold).map(([word, phonemes]) => line(word, phonemes)),
	"",
	...Object.entries(silver).flatMap(([word, phonemes]) => (word in gold ? [] : [line(word, phonemes)])),
];
await writeFile(
	new URL("../voice/english/dictionary.tsv.gz", import.meta.url),
	gzipSync(lines.join("\n"), { level: 9 }),
);
