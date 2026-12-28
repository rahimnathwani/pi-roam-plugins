// The agents write Markdown; WhatsApp has its own few marks (*bold*, _italic_, ~struck~, `code`) and shows the rest as
// typed. What it can't show is turned into what reads best as plain text.

/** WhatsApp folds long messages behind "Read more"; answers are sent in parts of about this length. */
export const MESSAGE_MAX = 4096;

export function toWhatsApp(markdown: string): string {
	return markdown
		.replaceAll("\r\n", "\n")
		.split(/(^```[^\n]*\n[\s\S]*?(?:^```[^\S\n]*$|(?![\s\S])))/m)
		.map((part, index) => (index % 2 === 1 ? codeBlock(part) : prose(part)))
		.join("")
		.trim();
}

/** A code block without its language, which WhatsApp would show as the first line of code. */
function codeBlock(block: string): string {
	const lines = block.replace(/\n+$/, "").split("\n");
	const code = lines.slice(1, lines.at(-1)?.startsWith("```") && lines.length > 1 ? -1 : undefined);
	return `\`\`\`\n${code.join("\n")}\n\`\`\``;
}

function prose(text: string): string {
	const lines = text.split("\n");
	const out: string[] = [];
	for (let at = 0; at < lines.length; at++) {
		if (isRow(lines[at]) && isDivider(lines[at + 1])) {
			const rows = [cells(lines[at])];
			for (at += 2; at < lines.length && isRow(lines[at]); at++) rows.push(cells(lines[at]));
			at--;
			out.push(table(rows));
			continue;
		}
		out.push(line(lines[at]));
	}
	return out.join("\n").replace(/\n{3,}/g, "\n\n");
}

function line(text: string): string {
	if (/^\s*([-*_])(?:\s*\1){2,}\s*$/.test(text)) return "";
	const heading = /^\s{0,3}#{1,6}\s+(.+?)\s*#*$/.exec(text);
	if (heading) return `*${inline(heading[1].replaceAll("**", "")).replaceAll("*", "")}*`;
	return inline(text.replace(/^(\s*)[*+]\s+/, "$1- "));
}

/** Marks within a line. Code is set aside first: nothing in it is a mark. */
function inline(text: string): string {
	return text
		.split(/(`[^`\n]+`)/)
		.map((part, index) => {
			if (index % 2 === 1) return part;
			return part
				.replace(/!?\[([^\]\n]*)\]\((\S+?)(?:\s+"[^"]*")?\)/g, (_, label: string, url: string) =>
					label === "" || label === url ? url : `${label} (${url})`,
				)
				.replace(/\*\*\*(?=\S)(.+?)(?<=\S)\*\*\*/g, "\u0001_$1_\u0001")
				.replace(/\*\*(?=\S)(.+?)(?<=\S)\*\*/g, "\u0001$1\u0001")
				.replace(/(?<![\w*\\])\*(?=[^\s*])([^*\n]*?[^\s*])\*(?![\w*])/g, "_$1_")
				.replaceAll("\u0001", "*")
				.replace(/~~(?=\S)(.+?)(?<=\S)~~/g, "~$1~")
				.replace(/\\([\\`*_{}[\]()#+\-.!~|>])/g, "$1");
		})
		.join("");
}

function isRow(text: string | undefined): text is string {
	return text !== undefined && /^\s*\|.*\|\s*$/.test(text);
}

function isDivider(text: string | undefined): boolean {
	return text !== undefined && /^\s*\|(?:\s*:?-+:?\s*\|)+\s*$/.test(text);
}

function cells(row: string): string[] {
	return row
		.trim()
		.slice(1, -1)
		.split(/(?<!\\)\|/)
		.map((cell) => cell.trim().replaceAll("\\|", "|").replaceAll("**", "").replaceAll("`", ""));
}

/** A table in fixed-width letters, its columns lined up. */
function table(rows: readonly string[][]): string {
	const widths = rows[0].map((_, column) => Math.max(...rows.map((row) => [...(row[column] ?? "")].length)));
	const lines = rows.map((row) =>
		widths
			.map((width, column) => {
				const cell = row[column] ?? "";
				return cell + " ".repeat(width - [...cell].length);
			})
			.join("  ")
			.trimEnd(),
	);
	return `\`\`\`\n${lines.join("\n")}\n\`\`\``;
}

const FENCE = "```";

/** `text` in parts of at most `max`, cut between paragraphs, lines or words; a code block cut in two stays code in both. */
export function split(text: string, max = MESSAGE_MAX): string[] {
	const parts: string[] = [];
	let rest = text;
	let reopen = "";
	while (reopen.length + rest.length > max) {
		const room = max - reopen.length - FENCE.length - 1;
		let cut = cutAt(rest, room);
		// Never between the two halves of an emoji.
		if (/[\uD800-\uDBFF]/.test(rest[cut - 1])) cut--;
		const part = reopen + rest.slice(0, cut).trimEnd();
		const open = part.split(FENCE).length % 2 === 0;
		parts.push(open ? `${part}\n${FENCE}` : part);
		rest = open ? rest.slice(cut).replace(/^\n/, "") : rest.slice(cut).trimStart();
		reopen = open ? `${FENCE}\n` : "";
	}
	if (rest.trim() !== "") parts.push(reopen + rest);
	return parts;
}

/** Where to cut `text` within `room`: the last good place in its second half, else at the limit. */
function cutAt(text: string, room: number): number {
	for (const separator of ["\n\n", "\n", " "]) {
		const at = text.lastIndexOf(separator, room - separator.length);
		if (at > room / 2) return at + separator.length;
	}
	return room;
}
