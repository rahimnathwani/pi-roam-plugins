// How hard a model thinks about one request. Providers write that in their own way, so this knows the common ones and
// leaves a request alone that it can't read.
import type { Api, Model } from "@earendil-works/pi-roam/v1/worker";

/** The levels at which someone would wait, as providers name them. */
const SLOW = new Set(["low", "medium", "high", "xhigh", "max"]);

/**
 * The body of a request that has the model answer without thinking first, or, where it can't, think at its "low";
 * `undefined` to send it as it is. "Low" is a wish: some models think for a minute all the same.
 */
export function thinkingLess(model: Model<Api>, payload: unknown): Record<string, unknown> | undefined {
	if (!isRecord(payload)) return undefined;
	const { off, low = "low" } = model.thinkingLevelMap ?? {};
	// `null`: the model has no such level.
	const least = off ?? low;
	// OpenAI's Chat Completions and what follows them.
	if (isSlower(payload.reasoning_effort, least)) return { ...payload, reasoning_effort: least };
	// OpenAI's Responses.
	const { reasoning, output_config: output } = payload;
	if (isRecord(reasoning) && isSlower(reasoning.effort, least))
		return { ...payload, reasoning: { ...reasoning, effort: least } };
	// Anthropic's Messages, where not thinking is no effort but another setting.
	if (isRecord(output) && isSlower(output.effort, low))
		return { ...payload, output_config: { ...output, effort: low } };
	return undefined;
}

/** Whether a request is set to a level above `least`. */
const isSlower = (level: unknown, least: string | null): least is string =>
	least !== null && level !== least && typeof level === "string" && SLOW.has(level);

const isRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === "object" && value !== null && !Array.isArray(value);
