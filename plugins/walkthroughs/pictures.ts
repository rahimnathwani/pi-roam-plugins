// What a slide shows, and the rule that a walkthrough shows pictures: code and text alone are read faster in a chat.
import { invalid } from "@earendil-works/pi-roam/v1";
import type { SlideText } from "./contract.ts";

/** How many slides may follow each other without a picture. */
const PLAIN_MAX = 2;

const PICTURE = /^ {0,3}(?:`{3,}|~{3,})[^\S\n]*(?:mermaid|svg)\b/im;

export function hasPicture({ body }: Pick<SlideText, "body">): boolean {
	return PICTURE.test(body);
}

/** How a drawing is written, for the agent and for the opening's writer. */
export const DRAWING = `\`\`\`svg with \`<svg viewBox="0 0 400 300">\` and in it, from back to front, the parts, each as \`<g id="its-name">\` around its shapes: \`path\`, \`rect\`, \`circle\`, \`ellipse\`, \`line\`. Curves where the real thing is round, natural colors as attributes, big enough to fill it. It stands on light paper: no background behind it. \`<path class="flow" stroke="#2f7fb5" d="…"/>\` is an arrow along which something moves. No text in it: Pi writes the name of a part beside it, from the id, when the voice points at it.`;

/** Which picture shows what, each as short as it can be: also what the guide teaches. */
export const PICTURES = `- A thing one could see, or see if it were cut open (an engine, an organ, a landscape, a device): a drawing, ${DRAWING}
- Who talks to whom, in order: \`sequenceDiagram\`, a line each: \`participant A as Agent\`, \`A->>S: make widget\`, \`S-->>A: version 1\`
- Parts and how they connect, a decision, a path through the code: \`flowchart LR\` with \`agent[Agent] -->|makes| widget[Widget]\`; \`subgraph Server\` … \`end\` puts parts inside something
- What can become of a thing: \`stateDiagram-v2\` with \`Draft --> Sent: send\`
- Sizes, counts, times: \`xychart-beta\`, then \`x-axis [HTML, State, Send]\`, \`y-axis "KB"\` and \`bar [2048, 1024, 64]\`
- What happened when: \`timeline\` with \`Make : version 1\`; what belongs to what: \`mindmap\``;

/** Refuses `added`, which go behind the first `at` of `slides`, when they make too many slides in a row without one. */
export function checkPictures(slides: readonly SlideText[], added: readonly SlideText[], at: number): void {
	const all = [...slides.slice(0, at), ...added, ...slides.slice(at)];
	let plain = 0;
	all.forEach((slide, index) => {
		plain = hasPicture(slide) ? 0 : plain + 1;
		// Only when one of `added` is among them.
		if (plain <= PLAIN_MAX || index < at || index - plain + 1 >= at + added.length) return;
		throw invalid(
			"args",
			`walkthroughs: slide ${JSON.stringify(slide.title)} would be number ${plain} in a row with only code or text. ` +
				`Show its point as a picture: a \`\`\`mermaid or \`\`\`svg block in \`body\` (\`code\` may stand beside it).\n${PICTURES}`,
		);
	});
}
