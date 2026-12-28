// Phonemes as Kokoro reads them (misaki's American set), and how endings and stress change them. The rules for -s, -ed
// and -ing are misaki's (Apache-2.0).

const VOWELS = new Set("AIOWYaiuæɑɔəɛɜɪʊʌᵻ");
const DIPHTHONGS = new Set("AIOWYʤʧ");
const PRIMARY = "ˈ";
const SECONDARY = "ˌ";

/** Whether the first sound of `phonemes` is a vowel; `undefined` when it has no sound. */
export function startsWithVowel(phonemes: string): boolean | undefined {
	const first = /[^ˈˌ]/.exec(phonemes)?.[0];
	return first === undefined ? undefined : VOWELS.has(first);
}

function hasVowel(phonemes: string): boolean {
	return [...phonemes].some((sound) => VOWELS.has(sound));
}

function markedBeforeVowel(phonemes: string, mark: string): string {
	const at = [...phonemes].findIndex((sound) => VOWELS.has(sound));
	return at < 0 ? phonemes : phonemes.slice(0, at) + mark + phonemes.slice(at);
}

/** A word that is not swallowed in its sentence, as one written with a capital: some stress, if it had none. */
export function unswallowed(phonemes: string): string {
	return /[ˈˌ]/.test(phonemes) ? phonemes : markedBeforeVowel(phonemes, SECONDARY);
}

/** The word its sentence is about: with a primary stress. */
export function emphasized(phonemes: string): string {
	if (phonemes.includes(PRIMARY)) return phonemes;
	return phonemes.includes(SECONDARY) ? phonemes.replace(SECONDARY, PRIMARY) : markedBeforeVowel(phonemes, PRIMARY);
}

/** Part of a longer word: without a primary stress. */
export function subdued(phonemes: string): string {
	return phonemes.replaceAll(PRIMARY, SECONDARY);
}

/** Part of a longer word that carries its stress: one primary stress. */
export function leading(phonemes: string): string {
	return emphasized(subdued(phonemes));
}

function weight(phonemes: string): number {
	return [...phonemes].reduce((sum, sound) => sum + (DIPHTHONGS.has(sound) ? 2 : 1), 0);
}

/** Words written as one ("read-only", "useEffect"), said as one: at most half of them keep their primary stress. */
export function joined(parts: readonly string[]): string {
	const stressed = parts.filter((part) => part.includes(PRIMARY));
	if (parts.length < 2 || stressed.length <= Math.ceil(parts.length / 2)) return parts.join("");
	const lightest = [...parts.keys()].sort(
		(a, b) =>
			Number(parts[a]!.includes(PRIMARY)) - Number(parts[b]!.includes(PRIMARY)) ||
			weight(parts[a]!) - weight(parts[b]!),
	);
	const demoted = new Set(lightest.slice(0, Math.floor(parts.length / 2)));
	return parts.map((part, at) => (demoted.has(at) ? subdued(part) : part)).join("");
}

/** With -s, as in "cats", "boxes" and "dogs". */
export function withS(phonemes: string): string {
	if (/[ptkfθ]$/.test(phonemes)) return `${phonemes}s`;
	return /[szʃʒʧʤ]$/.test(phonemes) ? `${phonemes}ᵻz` : `${phonemes}z`;
}

/** With -ed, as in "walked", "added" and "played". */
export function withEd(phonemes: string): string {
	if (/[pkfθʃsʧ]$/.test(phonemes)) return `${phonemes}t`;
	if (phonemes.endsWith("d")) return `${phonemes}ᵻd`;
	return phonemes.endsWith("t") ? `${flapped(phonemes)}ᵻd` : `${phonemes}d`;
}

/** With -ing. */
export function withIng(phonemes: string): string {
	return `${flapped(phonemes)}ɪŋ`;
}

/** A final t between vowels becomes an American flap: "waiting". */
function flapped(phonemes: string): string {
	return /[AIOWYiuæɑəɛɪɹʊʌ]t$/.test(phonemes) ? `${phonemes.slice(0, -1)}T` : phonemes;
}

/** Whether `phonemes` can be said as a word: it has a vowel. */
export const sayable = hasVowel;
