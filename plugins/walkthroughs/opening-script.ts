// The opening as a model writes it: a few slides in a plain form that can be read while it is still being written, so
// the first is on the screen before the last is thought of.
import type { SlideText } from "./contract.ts";
import { paragraphsOf } from "./narration.ts";
import { checkSlide } from "./slide-check.ts";

/** What a model answers when nobody asked for a walkthrough. */
const NO = "NO";

const FORM = `Answer in this form and nothing else, the slides separated by a line of three dashes:

TITLE: the slide's point, at most nine words
SHOW:
\`\`\`mermaid
flowchart LR
  you[You] -->|ask| agent[Agent]
\`\`\`
SAY: what the voice says
---
TITLE: …`;

const RULES = `You write the first half minute of a slide walkthrough that a voice tells. It plays while a colleague of yours reads up on the subject and writes the rest, so you know nothing but what is below.

Two slides:
1. The question itself, made concrete: a moment the viewer knows, and what is puzzling or at stake in it.
2. The way there: the parts the question names, and what the viewer should watch for in what follows.

- Say only what is true without looking anything up. Nothing about how it works inside, not even what seems likely: no "at once", no "nothing is sent", no "two things", no file names, no numbers. Your colleague would have to take it back. Ask instead: "Where does the click go?"
- Each slide has a small diagram of what you talk about: a flowchart, or a sequenceDiagram for who talks to whom. Two to five parts, labels of one to three words, no parentheses or quotes in them. Draw only parts that the question names or that everybody knows.
- 30 to 45 words of speech per slide: short sentences, said as to a colleague at your desk. No greeting, no "in this walkthrough", no "slide".
- Where you speak of a part of the diagram, link the words to its label, in lower case with hyphens: "your [agent](#agent) answers". One or two links per slide.`;

const TITLE_CARD = `Begin with a title card, before those two: a TITLE of at most seven words, no SHOW, and a SAY of one sentence of at most ten words.`;

const JUDGE = `First decide whether the last message asks for a walkthrough to be made now. When it doesn't (it talks about one that exists, asks a question about walkthroughs, or says not to make one), answer only: ${NO}`;

/** What to tell a model that writes the opening; `topic` when the title card has been made from it. */
export function openingPrompt(topic: string | undefined): string {
	const start =
		topic === undefined
			? `${JUDGE}\n\n${TITLE_CARD}`
			: `The title card ${JSON.stringify(topic)} is on the screen and has been said. Go on from there; don't repeat it.`;
	return `${RULES}\n\n${start}\n\n${FORM}`;
}

/** Reads the opening as it comes. */
export class OpeningReader {
	#text = "";
	#read = 0;

	/** Takes the next piece; answers the slides that are complete now. */
	take(piece: string): SlideText[] {
		this.#text += piece;
		return this.#slides(false);
	}

	/** The last slide, which nothing follows. */
	end(): SlideText[] {
		return this.#slides(true);
	}

	/** Whether it says that no walkthrough was asked for; `undefined` while that is open. */
	get declined(): boolean | undefined {
		const start = this.#text.trimStart();
		if (start.length < NO.length && NO.startsWith(start)) return undefined;
		return new RegExp(`^${NO}\\b`).test(start);
	}

	#slides(ended: boolean): SlideText[] {
		if (this.declined !== false) return [];
		const parts = this.#text.split(/^[^\S\n]*-{3,}[^\S\n]*\n/m);
		const complete = ended ? parts : parts.slice(0, -1);
		const slides = complete.slice(this.#read).flatMap((part) => slideOf(part) ?? []);
		this.#read = complete.length;
		return slides;
	}
}

function slideOf(part: string): SlideText | undefined {
	const title = plain(/^\W*TITLE\W*:(.+)$/im.exec(part)?.[1]);
	const narration = plain(/^\W*SAY\W*:([\s\S]+)/im.exec(part)?.[1]);
	const diagram = /^ {0,3}```mermaid[^\n]*\n[\s\S]*?^ {0,3}```/im.exec(part)?.[0];
	if (title === "" || narration === "") return undefined;
	return usable({ title, body: diagram ?? "", code: null, narration });
}

/** Without the bold marks that models like to put around a label and its text. */
const plain = (text = "") =>
	text
		.trim()
		.replace(/^\*+|\*+$/g, "")
		.trim();

/** The slide with what doesn't work taken out: nobody is there to correct it, and a plain slide is better than none. */
function usable(slide: SlideText): SlideText | undefined {
	const unlinked = {
		...slide,
		narration: paragraphsOf(slide.narration)
			.map(({ text }) => text)
			.join("\n\n"),
	};
	return [slide, unlinked, { ...unlinked, body: "" }].find((each) => {
		try {
			checkSlide(each);
			return true;
		} catch {
			return false;
		}
	});
}
