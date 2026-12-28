// The slide in the player's address, so a link or a reload opens at it.
import type { RouteShape } from "@earendil-works/pi-roam/v1/web";
import type { SlideId } from "./contract.ts";

export type ShownSlide = SlideId | "first";

export const SlideRoute: RouteShape<ShownSlide> = {
	parse: ([slide, ...rest]) => {
		if (slide === undefined) return { value: "first", inner: [] };
		return rest.length === 0 && /^[\w-]{1,64}$/.test(slide) ? { value: slide as SlideId, inner: [] } : undefined;
	},
	format: (slide) => (slide === "first" ? [] : [slide]),
};
