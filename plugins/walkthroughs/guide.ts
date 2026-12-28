// How to make a good walkthrough, as the agents read it before they write one.
import { agentTool, Workspace } from "@earendil-works/pi-roam/v1";
import { WalkthroughKind } from "./contract.ts";

const tool = (name: string) => agentTool(WalkthroughKind.name, name);

export const GUIDE = `A walkthrough explains something in slides with a voice that points at what it talks about: a change, how a part of the code works, an idea, a design, some maths. Pick it when watching and listening teaches faster than reading.

Making one:
1. ${tool("make")} with a name and one opening slide you can write without reading anything: the question, and why it matters. Then show it with ${agentTool(Workspace.name, "open")}({ thing: walkthrough }). It plays while you write the rest.
2. Read what you need, and ${tool("add")} one to three slides at a time, reading for the next between calls.
3. End with the takeaway, then ${tool("finish")}. You can still change slides after that.

A slide that wouldn't work is refused with the reason, and nothing of that call is kept: a diagram that can't be drawn, a link to lines or words that the slide doesn't show, a file that can't be read.

Slides:
- One point per slide, and its title says that point: "The lock is taken before the read", not "Locking".
- Show the thing itself: the code, the diagram, the table, the numbers. Bullets only when there is nothing to show, at most four, a few words each.
- \`code: { path, first, last }\` copies those lines of a file on your machine, with their real numbers. Show the 5 to 25 lines that matter. A change is a \`\`\`diff block in \`body\`; an invented sample is a fenced block there.
- A \`\`\`mermaid diagram for structure or order: at most about eight nodes, short labels, no parentheses in them.
- Code and a body stand side by side where there is room, so use both only when each is short.

Narration:
- Write for the ear: short sentences, said as you would to a colleague at your desk. 10 to 25 seconds per slide, which is 25 to 65 words, in one or two paragraphs. ${tool("make")} and ${tool("add")} answer about how long each slide is: shorten one of more than 30 seconds, or make it two.
- Don't read the slide out. Say why, what follows, what surprises.
- Point while you talk, one to three times per paragraph: \`[takes the lock](#12-14)\` marks lines 12 to 14 of the slide's code, numbered as in the file; \`[the queue](#job-queue)\` marks the words "job queue" where the slide first shows them, in its title, body, code or a node of its diagram. Write those words in lower case with a hyphen for whatever stands between them: \`Job.queue(next)\` is \`#job-queue-next\`. The words in the brackets are said, and the mark lasts until the next one or the end of the paragraph.
- Put names from code in backticks: \`takeLock()\` is then said "take lock". Write numbers, units, versions and paths as usual. No lists, headings, emoji or addresses.

Someone watching can ask about a slide. It reaches you as their message, a \`<walkthrough-question walkthrough="…" slide="…" at="…">\` element: \`at\` is what was being said when they stopped. Answer in the chat. When the answer belongs in the walkthrough, also ${tool("revise")} that slide or ${tool("add")} one \`after\` it.

${tool("revise")}, ${tool("remove")} and ${tool("arrange")} change what is there. Only slides whose narration changed are said again.`;
