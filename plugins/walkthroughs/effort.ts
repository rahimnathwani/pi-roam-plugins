// How hard a model thinks about one request. Providers write that in their own way, so this knows the common ones and
// leaves a request alone that it can't read.
import type { Api, Model } from "@earendil-works/pi-roam/v1/worker";

/** The levels that are above "low", as providers name them. */
const ABOVE_LOW = new Set(["medium", "high", "xhigh", "max"]);

/** The body of a request with its thinking level taken down to the model's "low"; `undefined` to send it as it is. */
export function thinkingLess(model: Model<Api>, payload: unknown): Record<string, unknown> | undefined {
	const low = model.thinkingLevelMap?.low;
	// `null`: the model has no such level.
	if (low === null || !isRecord(payload)) return undefined;
	const effort = low ?? "low";
	// OpenAI's Chat Completions and what follows them.
	if (isAboveLow(payload.reasoning_effort)) return { ...payload, reasoning_effort: effort };
	// OpenAI's Responses, and Anthropic's Messages.
	for (const key of ["reasoning", "output_config"]) {
		const settings = payload[key];
		if (isRecord(settings) && isAboveLow(settings.effort)) return { ...payload, [key]: { ...settings, effort } };
	}
	return undefined;
}

const isAboveLow = (level: unknown) => typeof level === "string" && ABOVE_LOW.has(level);

const isRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === "object" && value !== null && !Array.isArray(value);
