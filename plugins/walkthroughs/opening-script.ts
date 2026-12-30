// The opening as a model writes it: a few slides in a plain form that can be read while it is still being written, so
// the first is on the screen before the last is thought of.
import type { SlideText } from "./contract.ts";
import { paragraphsOf } from "./narration.ts";
import { DRAWING } from "./pictures.ts";
import { checkSlide, withoutLostLinks } from "./slide-check.ts";

/** What a model answers when nobody asked for a walkthrough. */
const NO = "NO";

const FORM = `Answer in this form and nothing else, the slides separated by a line of three dashes:

TITLE: the slide's point, at most nine words
SHOW:
\`\`\`mermaid
flowchart LR
  you[You] -->|ask| agent[Agent]
\`\`\`
SAY: You ask your [agent](#agent) for something small.
---
TITLE: …`;

const TASK = `You write the first half minute of a slide walkthrough that a voice tells. It plays while a colleague of yours reads up on the subject and writes the rest. They will explain how it works. You make the viewer want to know.

Take the subject in its plain, everyday sense, unless the conversation says otherwise.

Three slides:
1. A concrete scene in which someone meets this subject: who does what, and what they get. 12 to 20 words of speech, and a diagram of two or three parts, never a drawing: the viewer is waiting for it.
2. What is surprising about it: what most people get wrong, never ask, or would do in a way that fails. One such thing, that you are certain of. 30 to 40 words.
3. The one or two questions that the rest answers, each about a part of the picture. 25 to 35 words. When the subject is a thing one can see, this one shows a drawing of it in place of a diagram.`;

const MORE_TASK = `You write the next slides of a slide walkthrough that a voice tells. A colleague of yours is still reading up on the subject, and the viewer has nearly seen all there is. You keep them company with what one likes to know before the explanation.

Two slides, each 35 to 50 words, about two of these that haven't come up:
- What it is like: an everyday comparison that holds.
- Where one meets it, or something that works the same way.
- What a day without it would be like.
- A word one will need, and what it means.

- Your colleague explains how it works, step by step, right after you. Leave that to them, even if you know it.
- Say nothing that has been said, and end with no question: the explanation may take a moment longer.
- When a slide is about a thing one can see, it shows a drawing in place of a diagram, of that thing and close up. A word, an idea or a number is no such thing.`;

const RULES = `- Decide first which of two kinds the subject is, and keep to it:
  - Everybody could look it up in a textbook or an encyclopedia: say what is well known about it, and only what you are sure of.
  - It is one particular program, project, product, place or person, or something of the viewer's own: you know what kind of thing its name says, taken literally and in its own field, and nothing else. Your colleague will contradict every guess about how this one works: "it is saved in a file" and "it updates by itself" are guesses. So speak of the kind: for a program's job queue, what a job queue is for, what people do without one, and what everybody who builds one has to solve. No tale, and nothing that stands for something else.
- The viewer asks from inside Pi Roam, an app in which people work with AI agents that write and run code. A subject called "Pi Roam" is that app: it has nothing to do with notes, maps or the number pi.
- No history, no dates, no figures, no records: from memory they are too often wrong.
- Talk about the subject only. Never about "the question", "the parts", "this walkthrough", slides, or what the viewer should do or watch.
- A title is a statement about the subject, not the name of what the slide does. It takes nothing from these instructions.
- Each slide has a small picture of what you talk about, each another one. A diagram is a flowchart, or a sequenceDiagram for who talks to whom: two to five parts, labels of one to three words, no parentheses or quotes in them. A drawing is ${DRAWING} Six to twelve shapes are enough.
- Short sentences, said as to a colleague at your desk. No greeting.
- Where you speak of a part of the picture, link the words to its label, in lower case with hyphens, as in the form below. One or two links per slide.`;

const TITLE_CARD = `Begin with a title card, before those three: a TITLE that names the subject as the viewer did, in at most seven words, no SHOW, and a SAY of one sentence of at most ten words.`;

const JUDGE = `First decide whether the last message asks for a walkthrough to be made now. When it doesn't (it talks about one that exists, asks a question about walkthroughs, or says not to make one), answer only: ${NO}`;

/** What to tell a model that writes the opening; `topic` when the title card has been made from it. */
export function openingPrompt(topic: string | undefined): string {
	const start =
		topic === undefined
			? `${JUDGE}\n\n${TITLE_CARD}`
			: `The title card ${JSON.stringify(topic)} is on the screen and has been said. Go on from there; don't repeat it.`;
	return `${TASK}\n\n${RULES}\n\n${start}\n\n${FORM}`;
}

/** What to tell a model that goes on after `slides`, while the agent has none yet. */
export function morePrompt(slides: readonly SlideText[]): string {
	return `${MORE_TASK}\n\n${RULES}\n\nWhat has been said:\n${saidOn(slides)}\n\n${FORM}`;
}

/** What is said on `slides`, for a model. */
export function saidOn(slides: readonly Pick<SlideText, "title" | "narration">[]): string {
	const said = ({ narration }: Pick<SlideText, "narration">) =>
		paragraphsOf(narration)
			.map(({ text }) => text)
			.join(" ");
	return slides.map((slide) => `- ${slide.title}: ${said(slide)}`).join("\n");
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
		// A line that is still being written may go on.
		const parts = (ended ? `${this.#text}\n` : this.#text).split(/^[^\S\n]*-{3,}[^\S\n]*\n/m);
		const complete = ended ? parts : parts.slice(0, -1);
		const slides = complete.slice(this.#read).flatMap((part) => slideOf(part) ?? []);
		this.#read = complete.length;
		return slides;
	}
}

function slideOf(part: string): SlideText | undefined {
	const title = plain(/^\W*TITLE\W*:(.+)$/im.exec(part)?.[1]);
	const narration = plain(/^\W*SAY\W*:([\s\S]+)/im.exec(part)?.[1]);
	const picture = /^ {0,3}```(?:mermaid|svg)[^\n]*\n[\s\S]*?^ {0,3}```/im.exec(part)?.[0];
	if (title === "" || narration === "") return undefined;
	return usable({ title, body: picture ?? "", code: null, narration });
}

/** Without the bold marks that models like to put around a label and its text. */
const plain = (text = "") =>
	text
		.trim()
		.replace(/^\*+|\*+$/g, "")
		.trim();

/** The slide with what doesn't work taken out: nobody is there to correct it, and a plain slide is better than none. */
function usable(slide: SlideText): SlideText | undefined {
	return [slide, { ...slide, body: "" }]
		.map((each) => withoutLostLinks(each).slide)
		.find((each) => {
			try {
				checkSlide(each);
				return true;
			} catch {
				return false;
			}
		});
}
