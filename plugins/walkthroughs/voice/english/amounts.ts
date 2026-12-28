// Amounts with their units in words: "5ms", "16 GB", "3x".

/** Units as written, and as said of one and of several. One letter is a unit only right after its number. */
const UNITS: { readonly [unit: string]: readonly [one: string, many: string] } = {
	...regular({
		ns: "nanosecond",
		µs: "microsecond",
		// The Greek letter, which looks the same.
		"\u03bcs": "microsecond",
		us: "microsecond",
		ms: "millisecond",
		s: "second",
		sec: "second",
	}),
	...regular({ min: "minute", mins: "minute", h: "hour", hr: "hour", hrs: "hour" }),
	...regular({ KB: "kilobyte", kB: "kilobyte", MB: "megabyte", GB: "gigabyte", TB: "terabyte", PB: "petabyte" }),
	...regular({ KiB: "kibibyte", MiB: "mebibyte", GiB: "gibibyte", TiB: "tebibyte" }),
	...regular({ Kb: "kilobit", Mb: "megabit", Gb: "gigabit", px: "pixel", pt: "point", dB: "decibel", W: "watt" }),
	...rate({ kbps: "kilobit", Kbps: "kilobit", Mbps: "megabit", Gbps: "gigabit", "KB/s": "kilobyte" }),
	...rate({ "MB/s": "megabyte", "GB/s": "gigabyte", rps: "request", "req/s": "request", "tok/s": "token" }),
	...rate({ "ops/s": "operation" }),
	...{ Hz: ["hertz", "hertz"], kHz: ["kilohertz", "kilohertz"], MHz: ["megahertz", "megahertz"] },
	...{ GHz: ["gigahertz", "gigahertz"], fps: ["F P S", "F P S"], dpi: ["D P I", "D P I"], x: ["times", "times"] },
	...{ "×": ["times", "times"], qps: ["query per second", "queries per second"], K: ["thousand", "thousand"] },
	...{ M: ["million", "million"], B: ["billion", "billion"], LOC: ["line of code", "lines of code"] },
	...{ "°C": ["degree Celsius", "degrees Celsius"], "°F": ["degree Fahrenheit", "degrees Fahrenheit"] },
};

function regular(units: { readonly [unit: string]: string }) {
	return Object.fromEntries(Object.entries(units).map(([unit, one]) => [unit, [one, `${one}s`] as const]));
}

function rate(units: { readonly [unit: string]: string }) {
	return Object.fromEntries(
		Object.entries(units).map(([unit, one]) => [unit, [`${one} per second`, `${one}s per second`] as const]),
	);
}

const AMOUNT = String.raw`[~≈]?[-−]?\d+(?:[.,]\d+)*(?:[-–]\d+(?:[.,]\d+)*)?`;
const anyOf = (units: readonly string[]) =>
	[...units]
		.sort((a, b) => b.length - a.length)
		.map((unit) => RegExp.escape(unit))
		.join("|");
const TIGHT = new RegExp(`^(${AMOUNT})(${anyOf(Object.keys(UNITS))})$`);
/** An amount and its unit with a space between, for a longer pattern. */
export const AMOUNT_WITH_UNIT = String.raw`${AMOUNT} (?:${anyOf(Object.keys(UNITS).filter((unit) => unit.length > 1))})(?![\w/])`;

/** `5ms`, `~200 MB`, `3-5 min`; `undefined` for anything else. */
export function amountReading(written: string): string | undefined {
	const [, amount, unit] = TIGHT.exec(written.replace(" ", "")) ?? [];
	// "1990s" is a decade.
	if (amount === undefined || unit === undefined || /^\d{3}0s$/.test(written)) return undefined;
	const [one, many] = UNITS[unit]!;
	const number = amount
		.replace(/^[~≈]/, "")
		.replace(/^[-−]/, "minus ")
		.replace(/(\d)[-–](?=\d)/, "$1 to ");
	return `${/^[~≈]/.test(amount) ? "about " : ""}${number} ${number === "1" ? one : many}`;
}
