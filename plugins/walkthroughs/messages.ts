// The texts people read on the page.
import { formatNumber } from "@earendil-works/pi-roam/v1";
import { walkthroughsPlugin } from "./plugin.ts";

export const messages = walkthroughsPlugin.messages({
	en: {
		kindTitle: "Walkthrough",
		tickRead: "Watch",
		tickWrite: "Write",
		view: "Walkthrough",

		empty: "The first slide is on its way.",
		play: "Play",
		playOrPause: "Play or pause",
		pause: "Pause",
		previous: "Previous slide",
		next: "Next slide",
		slideOf: (slide: number, count: number) => `${formatNumber(slide)} of ${formatNumber(count)}`,
		slides: "Slides",
		goTo: (slide: number, title: string) => `Slide ${formatNumber(slide)}: ${title}`,
		speedAndVoice: (speed: number) => `Speed ${formatNumber(speed)}×, and voice`,
		speed: "Speed",
		times: (speed: number) => `${formatNumber(speed)}×`,
		voice: "Voice",
		voiceName: (voice: string) => {
			const [accent = "", name = ""] = voice.split("_");
			return `${name.charAt(0).toUpperCase()}${name.slice(1)} (${accent.endsWith("f") ? "woman" : "man"})`;
		},
		codeLines: (first: number, last: number) =>
			first === last ? `line ${formatNumber(first)}` : `lines ${formatNumber(first)}–${formatNumber(last)}`,

		voiceLoading: "Getting the voice, once for this Pi.",
		percent: (percent: number) => `${formatNumber(percent)}%`,
		voiceFailed: "The voice could not be downloaded.",
		speechWaiting: "The voice for this slide is being made.",
		speechFailed: "The voice for this slide could not be made.",
		soundFailed: "The sound could not be played.",
		retry: "Try again",
		more: "That’s all so far. More slides may follow.",

		ask: "Ask about this slide",
		askLabel: "Your question",
		askHint: "What would you like to know?",
		askSend: "Ask",
		asked: "Asked. The answer comes in the chat.",
		noSession: "Questions go to the agent of the session a walkthrough is in: this one is in none.",
		mayNotSend: "You may not send messages to this session’s agent.",
		gone: "This slide was removed.",
		full: (max: number) => `A walkthrough holds ${formatNumber(max)} slides at most.`,

		cardMade: "Made a walkthrough",
		cardMaking: "Making a walkthrough",
		cardAdded: "Wrote slides",
		cardAdding: "Writing slides",
		cardRevised: "Revised a slide",
		cardRevising: "Revising a slide",
		cardArranged: "Rearranged slides",
		cardArranging: "Rearranging slides",
		cardRemoved: "Removed a slide",
		cardRemoving: "Removing a slide",
		cardFinished: "Finished the walkthrough",
		cardFinishing: "Finishing the walkthrough",
		cardRead: "Read the walkthrough",
		cardReading: "Reading the walkthrough",
		cardSteps: (count: number) => (count === 1 ? "1 walkthrough step" : `${formatNumber(count)} walkthrough steps`),
		itemMade: "Made",
		itemUnseen: "Made something",
	},
});
