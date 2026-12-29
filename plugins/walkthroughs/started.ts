// The walkthrough that a session's worker has started for someone (`opening.ts`), kept so that a page which opens the
// session a moment later still brings it to the front (`started-commands.tsx`).
import { type FacetHost, method, nul, type PiRoamPrincipal, union } from "@earendil-works/pi-roam/v1";
import { admitBySessionAccess } from "@earendil-works/pi-roam/v1/worker";
import { Started, StartedWalkthroughs } from "./contract.ts";
import { walkthroughsPlugin } from "./plugin.ts";

/** The session's own: `opening.ts` writes it. */
export const Starts = walkthroughsPlugin.local("starts", {
	version: 1,
	params: {},
	members: { latest: union([Started, nul()]), started: method(Started) },
});

export function serveStarted(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(Starts, (_params, self) => {
		const latest = self.writable<Started | null>(null);
		return {
			latest: self.derive([latest], ([now]) => now),
			started: async (walkthrough) => {
				latest.set(walkthrough);
				return null;
			},
		};
	});
	host.serve(
		StartedWalkthroughs,
		(_params, _principal, _admitted, self) => {
			const starts = self.get(Starts, {});
			return { latest: () => starts.latest };
		},
		{ admit: admitBySessionAccess(StartedWalkthroughs) },
	);
}
