// Numbers in words, as people say them: "1,024", "3.14", "2nd", "1990s", "$4.50", "1024" as "ten twenty-four".

const ONES = (
	"zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen " +
	"eighteen nineteen"
).split(" ");
const TENS = "zero ten twenty thirty forty fifty sixty seventy eighty ninety".split(" ");
const THOUSANDS = ["", "thousand", "million", "billion", "trillion", "quadrillion"];
const ORDINALS: { readonly [cardinal: string]: string } = {
	one: "first",
	two: "second",
	three: "third",
	five: "fifth",
	eight: "eighth",
	nine: "ninth",
	twelve: "twelfth",
};
const CURRENCIES: { readonly [sign: string]: readonly [unit: string, units: string, cent: string, cents: string] } = {
	$: ["dollar", "dollars", "cent", "cents"],
	"£": ["pound", "pounds", "penny", "pence"],
	"€": ["euro", "euros", "cent", "cents"],
};

/** A number as prose has it: a sign, a currency, groups of three, a decimal part, and an ending (-th, -s, %). */
const NUMBER = /^([-−+]?)([$£€]?)(\d{1,3}(?:,\d{3})+|\d+)?(?:\.(\d+))?(st|nd|rd|th|'?s|%|[kKmMbB](?!\w))?$/;

/** The number `written` in words; `undefined` when it is none. */
export function numberWords(written: string): string | undefined {
	const [found, sign, currency = "", whole = "", decimals, ending = ""] = NUMBER.exec(written) ?? [];
	if (found === undefined || (whole === "" && decimals === undefined)) return undefined;
	const digits = whole.replaceAll(",", "");
	const words = [
		sign === "" ? "" : sign === "+" ? "plus" : "minus",
		currency === ""
			? ended(amount(whole, digits, decimals), ending)
			: money(CURRENCIES[currency]!, digits, decimals, ending),
	];
	return words.join(" ").trim();
}

function amount(whole: string, digits: string, decimals: string | undefined): string {
	if (decimals !== undefined) return `${digits === "" ? "" : `${cardinal(digits)} `}point ${eachDigit(decimals)}`;
	if (/^0\d/.test(digits)) return eachDigit(digits);
	// Without a comma, four digits are said in pairs: years, ports, sizes.
	return whole.length === 4 && !/^\d0{3}$/.test(digits) ? pairs(digits) : cardinal(digits);
}

function ended(words: string, ending: string): string {
	switch (ending) {
		case "":
			return words;
		case "%":
			return `${words} percent`;
		case "s":
		case "'s":
			return words.endsWith("y") ? `${words.slice(0, -1)}ies` : `${words}s`;
		case "st":
		case "nd":
		case "rd":
		case "th":
			return ordinal(words);
		default:
			return `${words} ${{ k: "thousand", m: "million", b: "billion" }[ending.toLowerCase()]}`;
	}
}

function money(
	[unit, units, cent, cents]: (typeof CURRENCIES)[string],
	digits: string,
	decimals: string | undefined,
	ending: string,
): string {
	// "$1.5M", and "$0.0125", which has no whole cents.
	if (ending !== "" || (decimals !== undefined && decimals.length !== 2))
		return `${ended(amount("", digits, decimals), ending)} ${units}`;
	const small = Number(decimals ?? 0);
	const parts = [
		Number(digits) === 0 && small > 0 ? "" : `${cardinal(digits)} ${Number(digits) === 1 ? unit : units}`,
		small === 0 ? "" : `${cardinal(String(small))} ${small === 1 ? cent : cents}`,
	];
	return parts.filter(Boolean).join(" and ");
}

export function eachDigit(digits: string): string {
	return [...digits].map((digit) => ONES[Number(digit)]).join(" ");
}

/** A whole number in words. One with more digits than have a name is said digit by digit. */
export function cardinal(digits: string): string {
	const plain = digits.replace(/^0+(?=\d)/, "");
	if (plain === "" || plain === "0") return "zero";
	if (plain.length > THOUSANDS.length * 3) return eachDigit(plain);
	const groups = plain.padStart(Math.ceil(plain.length / 3) * 3, "0").match(/\d{3}/g)!;
	return groups
		.flatMap((group, at) => {
			const words = belowThousand(Number(group));
			return words === "" ? [] : [`${words} ${THOUSANDS[groups.length - 1 - at]}`.trim()];
		})
		.join(" ");
}

function belowThousand(value: number): string {
	const hundreds = Math.floor(value / 100);
	const rest = value % 100;
	return [hundreds > 0 ? `${ONES[hundreds]} hundred` : "", rest > 0 ? belowHundred(rest) : ""]
		.filter(Boolean)
		.join(" ");
}

function belowHundred(value: number): string {
	if (value < 20) return ONES[value]!;
	const ones = value % 10;
	return ones === 0 ? TENS[Math.floor(value / 10)]! : `${TENS[Math.floor(value / 10)]} ${ONES[ones]}`;
}

/** Four digits as years are said: 1984, 1905, 1900, but 2005. */
function pairs(digits: string): string {
	const first = Number(digits.slice(0, 2));
	const second = Number(digits.slice(2));
	if (digits[1] === "0" && second < 10) return cardinal(digits);
	if (second === 0) return `${belowHundred(first)} hundred`;
	return `${belowHundred(first)} ${second < 10 ? `oh ${ONES[second]}` : belowHundred(second)}`;
}

function ordinal(cardinal: string): string {
	const last = cardinal.split(" ").at(-1)!;
	const said = ORDINALS[last] ?? (last.endsWith("y") ? `${last.slice(0, -1)}ieth` : `${last}th`);
	return cardinal.slice(0, cardinal.length - last.length) + said;
}
