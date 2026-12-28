// A slide: its title over its text and its code, side by side where there is room for both.
import { Markdown } from "@earendil-works/elanor-markdown/react";
import { CodeLines, codeLanguage, type ShownLines, useCodeColors, useMessages } from "@earendil-works/pi-roam/v1/web";
import { type CSSProperties, memo, type ReactNode, useCallback, useMemo, useState } from "react";
import type { Code, Slide } from "./contract.ts";
import { messages } from "./messages.ts";
import styles from "./walkthrough.module.css";

/** Drawn again only when the slide's own parts change, not when its sound comes. */
export const SlideParts = memo(
	function SlideParts({ slide: { title, body, code } }: { readonly slide: Slide }) {
		return (
			<>
				<h2 className={styles.title}>{title}</h2>
				{body.trim() === "" ? null : (
					<div className={styles.body}>
						<Markdown text={body} />
					</div>
				)}
				{code === null ? null : <CodeFigure code={code} />}
			</>
		);
	},
	({ slide: a }, { slide: b }) => a.title === b.title && a.body === b.body && sameCode(a.code, b.code),
);

function sameCode(a: Code | null, b: Code | null): boolean {
	return a === b || (a?.path === b?.path && a?.first === b?.first && a?.text === b?.text);
}

/** The columns a line is indented by, a tab counting for two (`tab-size`). */
function indentOf(line: string): number {
	const indent = /^\s*/.exec(line)![0];
	return indent.replaceAll("\t", "  ").length;
}

function CodeFigure({ code: { path, first, text } }: { readonly code: Code }) {
	const { t } = useMessages(messages);
	const lines = useMemo(() => text.split("\n"), [text]);
	const [shown, setShown] = useState<ShownLines>();
	const colors = useCodeColors(text, codeLanguage(path), shown);
	const line = useCallback(
		(index: number, content: ReactNode) => (
			<span className={styles.line} data-line={first + index}>
				<span aria-hidden="true" className={styles.number} data-unmarked="">
					{first + index}
				</span>
				<span className={styles.text} style={{ "--indent": `${indentOf(lines[index]!)}ch` } as CSSProperties}>
					{content}
					{"\n"}
				</span>
			</span>
		),
		[first, lines],
	);
	return (
		<figure className={styles.code}>
			<figcaption data-unmarked="">
				<span className={styles.path}>{path}</span> <span>{t("codeLines", first, first + lines.length - 1)}</span>
			</figcaption>
			<pre>
				<code>
					<CodeLines colors={colors} line={line} lines={lines} onShown={setShown} />
				</code>
			</pre>
		</figure>
	);
}
