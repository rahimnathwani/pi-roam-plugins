// Asking the agent about the slide that is shown, and the question as the transcript draws it.
import { Button, IconButton, Text, TextArea } from "@earendil-works/elanor-react";
import { uuidv7 } from "@earendil-works/pi-roam/v1";
import { thingMentionType } from "@earendil-works/pi-roam/v1/mentions";
import {
	type Access,
	ChatBubbleIcon,
	ErrorLine,
	Popover,
	useAction,
	useMessages,
	usePopup,
} from "@earendil-works/pi-roam/v1/web";
import { type EntryRendererProps, MessageMention } from "@earendil-works/pi-roam/v1/web/transcript";
import { useMemo, useState } from "react";
import { QUESTION_MAX, type QuestionData, type SlideId, WalkthroughKind } from "./contract.ts";
import { messages } from "./messages.ts";
import styles from "./walkthrough.module.css";

interface AskProps {
	readonly read: Access<typeof WalkthroughKind.contract, "read">;
	readonly slide: SlideId;
	/** The paragraph that is being said. */
	readonly paragraph: number;
	/** The voice stops while the person thinks and writes. */
	readonly onOpen: () => void;
}

export function Ask({ read, slide, paragraph, onOpen }: AskProps) {
	const { t } = useMessages(messages);
	const popup = usePopup();
	const action = useAction(read);
	const [text, setText] = useState("");
	const [sent, setSent] = useState(false);
	const send = async () => {
		const question = text.trim();
		const result = await action.run((ctx) =>
			read.ask({ slide, paragraph, text: question, requestId: uuidv7() }, ctx),
		);
		if (result.kind !== "done") return;
		setText("");
		setSent(true);
	};
	const open = (opened: boolean) => {
		if (!opened) return;
		setSent(false);
		onOpen();
	};
	return (
		<Popover.Root onOpenChangeComplete={open} popup={popup}>
			<Popover.Trigger
				render={<IconButton aria-label={t("ask")} density="default" hierarchy="tertiary" title={t("ask")} />}
			>
				<ChatBubbleIcon />
			</Popover.Trigger>
			<Popover.Portal>
				<Popover.Positioner align="end" side="top" sideOffset={4}>
					<Popover.Popup aria-label={t("ask")} className={styles.ask}>
						{sent ? (
							<Text data-asked="" role="status">
								{t("asked")}
							</Text>
						) : (
							<>
								<TextArea
									data-question=""
									aria-label={t("askLabel")}
									autoFocus
									maxLength={QUESTION_MAX}
									onValueChange={(value: string) => setText(value)}
									placeholder={t("askHint")}
									value={text}
								/>
								{action.error === undefined ? null : <ErrorLine text={action.error} />}
								<div className={styles.askActions}>
									<Button
										data-ask=""
										density="compact"
										disabled={text.trim() === ""}
										onClick={send}
										pending={action.pending}
									>
										{t("askSend")}
									</Button>
								</div>
							</>
						)}
					</Popover.Popup>
				</Popover.Positioner>
			</Popover.Portal>
		</Popover.Root>
	);
}

const MENTION = thingMentionType(WalkthroughKind).name;

export function QuestionBody({ entry, session }: EntryRendererProps<QuestionData>) {
	const { walkthrough, name, title, text } = entry.data;
	const subject = useMemo(() => ({ workspace: session, thing: walkthrough }), [session, walkthrough]);
	return (
		<div className={styles.question}>
			<div className={styles.questionFrom}>
				<MessageMention label={name} subject={subject} type={MENTION} />
				<span>{title}</span>
			</div>
			<span>{text}</span>
		</div>
	);
}
