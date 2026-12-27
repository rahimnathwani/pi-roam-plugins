// The agents' `send_file`. The file is read on the agent's machine; the server alone knows the chat and the login.
import { bool, obj, opt, str } from "@earendil-works/pi-roam/v1";
import { chord } from "@earendil-works/pi-roam/v1/worker";
import { answered, defineTool } from "@earendil-works/pi-roam/v1/worker/harness";
import { FILE_BYTES_MAX, WhatsAppRelay } from "./own.ts";

export const SEND_DESCRIPTION =
	"WhatsApp: send a file from your machine to the chat you answer in (only in sessions bridged to WhatsApp).";
export const SEND_INSTRUCTIONS =
	"In a session bridged to WhatsApp, send_file({ path, caption?, voice? }) sends a file of up to 50 MiB to its chat. " +
	"Photos (jpg, png), videos (mp4) and sound (mp3, m4a, ogg) are shown in the chat, anything else as a document. " +
	"voice: true sends an .ogg file with Opus sound as a voice note. Your final answer is sent as usual.";

export function sendFileTool() {
	return defineTool({
		name: "send-file",
		description:
			"Sends the file at path (a full path on your machine) to this WhatsApp chat, with an optional caption.",
		parameters: obj({ path: str({ min: 1 }), caption: opt(str({ max: 1024 })), voice: opt(bool()) }),
		structuredOutputSchema: obj({ chat: str() }),
		execute: async ({ path, caption, voice }, api, context) => {
			const env = api.env;
			if (env === undefined) throw new Error("whatsapp: you work on no machine, so there is no file to send");
			const info = await env.fileInfo(path, context);
			if (!info.ok) throw new Error(`whatsapp: ${path}: ${info.error.message}`);
			if (info.value.size > FILE_BYTES_MAX) throw new Error(`whatsapp: ${path} is larger than 50 MiB`);
			const read = await env.readBinaryFile(path, context);
			if (!read.ok) throw new Error(`whatsapp: ${path}: ${read.error.message}`);
			const name = (path.split(/[\\/]/).at(-1) || "file").slice(-300);
			const sent = await chord(async (ctx) => {
				const principal = ctx.principal;
				if (principal?.kind !== "worker") throw new Error("whatsapp: not a session's worker");
				const relay = await ctx.get(WhatsAppRelay, { session: principal.session });
				return relay.sendFile(
					{
						name,
						data: read.value,
						...(caption === undefined ? {} : { caption }),
						...(voice === true ? { voice: true as const } : {}),
					},
					ctx,
				);
			}, context);
			return answered(sent);
		},
	});
}
