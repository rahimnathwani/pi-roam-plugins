// The server facet: the bridge, the relay each bridged session's worker reports through, and the number kind.
import {
	type Admission,
	allow,
	constant,
	defineFacet,
	deny,
	invalid,
	type PiRoamPrincipal,
	type SessionId,
} from "@earendil-works/pi-roam/v1";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { serveBridge } from "./bridge.ts";
import { NumberKind } from "./contract.ts";
import { WhatsAppBridge } from "./own.server.ts";
import { WhatsAppRelay } from "./own.ts";

const OWN_WORKER: Admission<Record<string, never>> = allow({});
const NOT_OWN: Admission<never> = deny("whatsapp: a session's own worker only");

export default defineFacet((host) => {
	serveBridge(host);

	host.serve(
		WhatsAppRelay,
		({ session }, _principal, _admitted, self) => {
			const bridge = self.get(WhatsAppBridge, {});
			return {
				bridge: self.derive([bridge.sessions], ([sessions]) => sessions[session] ?? null),
				ended: (end, ctx) => bridge.ended({ session, end }, ctx),
				sendFile: (file, ctx) => bridge.sendFile({ session, ...file }, ctx),
			};
		},
		{
			admit: ({ session }: { readonly session: SessionId }, principal: PiRoamPrincipal) =>
				constant(principal.kind === "worker" && principal.session === session ? OWN_WORKER : NOT_OWN),
		},
	);

	thingServer(host, NumberKind, {
		implement: ({ thing: number, self }) => {
			const bridge = self.get(WhatsAppBridge, {});
			return {
				status: () =>
					self.derive([bridge.numbers], ([all]) => all[number]?.status ?? ({ kind: "unlinked" } as const)),
				pairing: () => self.derive([bridge.numbers], ([all]) => all[number]?.pairing ?? null),
				enabled: () => self.derive([bridge.numbers], ([all]) => all[number]?.enabled ?? true),
				owner: () => self.derive([bridge.numbers], ([all]) => all[number]?.owner ?? ""),
				ownerFound: () => self.derive([bridge.numbers], ([all]) => all[number]?.ownerFound ?? true),
				direct: () => self.derive([bridge.numbers], ([all]) => all[number]?.direct ?? null),
				groups: () => self.derive([bridge.numbers], ([all]) => all[number]?.groups ?? []),
				speech: () => self.derive([bridge.numbers], ([all]) => all[number]?.speech ?? null),
				setOwner: (args, ctx) => bridge.setOwner({ number, ...args }, ctx),
				link: (args, ctx) => bridge.link({ number, ...args }, ctx),
				cancelLink: (_, ctx) => bridge.cancelLink({ number }, ctx),
				unlink: (_, ctx) => bridge.unlink({ number }, ctx),
				setEnabled: (args, ctx) => bridge.setEnabled({ number, ...args }, ctx),
				switchGroup: (args, ctx) => bridge.switchGroup({ number, ...args }, ctx),
				setAudience: (args, ctx) => bridge.setAudience({ number, ...args }, ctx),
				setSpeech: (args, ctx) => bridge.setSpeech({ number, ...args }, ctx),
				removeSpeech: (_, ctx) => bridge.removeSpeech({ number }, ctx),
			};
		},
		making: async ({ thing, workspace, by }, ctx) => {
			if (by.kind !== "person") throw invalid("args", "whatsapp: only a person can add a number");
			await (await ctx.get(WhatsAppBridge, {})).made({ number: thing, workspace, maker: by.person }, ctx);
		},
		deleted: async (thing, ctx) => {
			await (await ctx.get(WhatsAppBridge, {})).clear({ number: thing }, ctx);
		},
	});
});
