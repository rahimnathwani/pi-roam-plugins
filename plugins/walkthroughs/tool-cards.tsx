// The agents' walkthrough calls as the transcript shows them. A made walkthrough gets a card that opens it.
import { agentTool, type FacetSelf } from "@earendil-works/pi-roam/v1";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import {
	type ItemCall,
	type Label,
	ThingItem,
	type ToolCard,
	toolCard,
} from "@earendil-works/pi-roam/v1/web/transcript";
import { type WalkthroughId, WalkthroughKind } from "./contract.ts";
import { messages } from "./messages.ts";

const WORDS = {
	make: ["cardMade", "cardMaking"],
	add: ["cardAdded", "cardAdding"],
	revise: ["cardRevised", "cardRevising"],
	remove: ["cardRemoved", "cardRemoving"],
	arrange: ["cardArranged", "cardArranging"],
	finish: ["cardFinished", "cardFinishing"],
	read: ["cardRead", "cardReading"],
} as const;

export function walkthroughCards(self: FacetSelf): void {
	for (const [tool, [done, running]] of Object.entries(WORDS)) {
		const label = (verb: typeof done | typeof running) => (): Label => ({
			kind: "tool",
			verb: messages.message(verb),
		});
		const card: ToolCard = {
			describe: label(done),
			running: label(running),
			summary: (count) => ({ message: messages.message("cardSteps", count), count }),
		};
		toolCard(
			self,
			agentTool(WalkthroughKind.name, tool),
			tool === "make" ? { ...card, standalone: true, item: Made } : card,
		);
	}
}

function Made({ call }: { readonly call: ItemCall }) {
	const { t } = useMessages(messages);
	const walkthrough = madeBy(call);
	if (walkthrough === undefined) return null;
	return <ThingItem said={t("itemMade")} session={call.session} thing={walkthrough} unseen={t("itemUnseen")} />;
}

/** The walkthrough a call made; none for a call that failed. A settled script keeps only its calls' subjects. */
function madeBy({ subject, output }: ItemCall): WalkthroughId | undefined {
	const kept = subject?.walkthrough;
	if (typeof kept === "string") return kept as WalkthroughId;
	try {
		const answer = JSON.parse(output ?? "null") as { readonly walkthrough?: unknown } | null;
		return typeof answer?.walkthrough === "string" ? (answer.walkthrough as WalkthroughId) : undefined;
	} catch {
		return undefined;
	}
}
