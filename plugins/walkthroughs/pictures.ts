// What a slide shows, and the rule that a walkthrough shows pictures: code and text alone are read faster in a chat.
import { invalid } from "@earendil-works/pi-roam/v1";
import type { SlideText } from "./contract.ts";

/** How many slides may follow each other without a picture. */
const PLAIN_MAX = 2;

const DIAGRAM = /^ {0,3}(?:`{3,}|~{3,})[^\S\n]*mermaid\b/m;

export function hasPicture({ body }: Pick<SlideText, "body">): boolean {
	return DIAGRAM.test(body);
}

/** Which diagram shows what, each as short as it can be: also what the guide teaches. */
export const PICTURES = `- Who talks to whom, in order: \`sequenceDiagram\`, a line each: \`participant A as Agent\`, \`A->>S: make widget\`, \`S-->>A: version 1\`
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
				`Show its point as a picture: a \`\`\`mermaid block in \`body\` (\`code\` may stand beside it).\n${PICTURES}`,
		);
	});
}
