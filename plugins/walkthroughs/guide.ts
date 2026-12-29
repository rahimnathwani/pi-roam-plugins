// How to make a good walkthrough, as the agents read it: from the namespace's instructions, from `make`'s answer, and
// beside a request whose walkthrough Pi has started (`opening.ts`).
import { agentTool, Workspace } from "@earendil-works/pi-roam/v1";
import { type WalkthroughId, WalkthroughKind } from "./contract.ts";
import { PICTURES } from "./pictures.ts";

const tool = (name: string) => agentTool(WalkthroughKind.name, name);

/** A call that works as it stands, so nobody has to look the tools up first. */
const example = (walkthrough: string) => `\`\`\`js
await tools.${tool("add")}({ walkthrough: ${walkthrough}, slides: [
  { title: "The agent writes it, the server keeps it",
    body: "\`\`\`mermaid\\nsequenceDiagram\\n  participant A as Agent\\n  participant S as Server\\n  A->>S: make widget\\n  S-->>A: version 1\\n\`\`\`",
    narration: "The [agent](#agent) sends the whole page in [one call](#make-widget). What comes back is only [a number](#version-1)." },
  { title: "Every change is a new version",
    code: { path: "src/store.ts", first: 125, last: 132 },
    narration: "Nothing is changed in place. It [adds one](#128) and writes a new row, so you can always go back." },
] });
\`\`\``;

/** What it takes, for an agent that would look it up first. */
const SIGNATURE = `Its arguments: \`{ walkthrough, slides: { title, narration, body?, code?: { path, first?, last? } }[], after? }\`. It answers \`{ slides: { slide, seconds }[] }\`; ${tool("finish")} takes \`{ walkthrough }\`.`;

const AHEAD = `Someone is watching while you write, so stay ahead of them:
- Add the first slides after reading one or two things, not after planning everything. You need no outline: what you learn next goes into the next slides.
- One script does both: first add the slides you can write now, one to three of them, then read what the next ones need and return it.
- Don't plan or draft slides in your thoughts: write them straight into the call. A few sentences of thought per step are enough.
- Six to ten slides are enough for most subjects. End with the takeaway, then ${tool("finish")}. You can still change slides after that.`;

const RULES = `Slides:
- One point per slide, and its title says that point: "The lock is taken before the read", not "Locking".
- Show, don't list. Most slides have a picture: a \`\`\`mermaid diagram in \`body\`. After two slides in a row with only code or text, a third is refused. Use at most eight parts, with labels of one to three words and no parentheses in them.
${PICTURES}
- Code only where the code itself is the point: \`code: { path, first, last }\` copies those lines of a file on your machine, 5 to 15 of them. It may stand beside a diagram. A change is a \`\`\`diff block in \`body\`.
- Tables for comparisons, \`$maths$\` for formulas. Bullets only at the end, at most four, a few words each.

Narration:
- Write for the ear: short sentences, said as you would to a colleague at your desk. 25 to 65 words per slide, which is 10 to 25 seconds. Don't read the slide out: say why, what follows, what surprises.
- Point while you talk, two to four times per slide: the parts of a diagram appear as the voice comes to them. \`[the queue](#job-queue)\` marks the words "job queue" where the slide shows them, such as a part of its diagram or the label of an arrow, written in lower case with hyphens. \`[takes the lock](#12-14)\` marks lines 12 to 14 of the slide's code, numbered as in the file. The words in the brackets are said.
- Put names from code in backticks: \`takeLock()\` is then said "take lock". No lists, headings, emoji or addresses.

A slide whose diagram can't be drawn is refused with the reason, and nothing of that call is kept.`;

const LATER = `Someone watching can ask about a slide. It reaches you as their message, a \`<walkthrough-question walkthrough="…" slide="…" at="…">\` element: \`at\` is what was being said when they stopped. Answer in the chat. When the answer belongs in the walkthrough, also ${tool("revise")} that slide or ${tool("add")} one \`after\` it.

${tool("revise")}, ${tool("remove")} and ${tool("arrange")} change what is there. Only slides whose narration changed are said again.`;

export const GUIDE = `A walkthrough explains something in slides with a voice that points at what it talks about: a change, how a part of the code works, an idea, a design, some maths. Pick it when watching and listening teaches faster than reading.

Before you read anything, ${tool("make")} it with one opening slide you can write from the request alone: the question, and why it matters. Show it with ${agentTool(Workspace.name, "open")}({ thing: walkthrough }): it plays while you write the rest.

${example("walkthrough")}

${AHEAD}

${RULES}

${LATER}`;

/** What `make` answers besides the walkthrough: agents call it without having read the instructions. */
export const NEXT = `${AHEAD}\n\n${RULES}`;

/** What stands beside the request for walkthrough `walkthrough`, which Pi has started. */
export function startedNote(walkthrough: WalkthroughId): string {
	return `<walkthrough-started walkthrough="${walkthrough}">
Pi has made this walkthrough for the request above and opened it beside the chat. It is playing now, with an opening of about half a minute that says what the question is and why it matters. Don't make or open another, and don't repeat the opening. You write everything that explains the subject, from this step on, with this tool, as here. You have all of it in front of you, so don't look it up:

${example(JSON.stringify(walkthrough))}
${SIGNATURE}

${AHEAD}

${RULES}

When you are done, say so in the chat in one or two sentences: the walkthrough is the answer.
</walkthrough-started>`;
}
