// How fast a person listens, kept on their device for every walkthrough.
import { num } from "@earendil-works/pi-roam/v1";
import { walkthroughsWeb } from "./web-plugin.ts";

export const SPEEDS = [0.75, 1, 1.25, 1.5, 1.75, 2];

export const Speed = walkthroughsWeb.pageSlot<number>("speed", {
	initial: 1,
	stored: { version: 1, schema: num({ min: 0.5, max: 4 }) },
});
