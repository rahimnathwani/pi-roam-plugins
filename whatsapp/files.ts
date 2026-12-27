// Names of files coming in, and how WhatsApp shows files going out.
import type { AnyMessageContent } from "baileys";

const IMAGES: Readonly<Record<string, string>> = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png" };
const VIDEOS: Readonly<Record<string, string>> = { mp4: "video/mp4" };
const AUDIO: Readonly<Record<string, string>> = {
	aac: "audio/aac",
	m4a: "audio/mp4",
	mp3: "audio/mpeg",
	ogg: "audio/ogg; codecs=opus",
	opus: "audio/ogg; codecs=opus",
};
const DOCUMENTS: Readonly<Record<string, string>> = {
	csv: "text/csv",
	docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
	html: "text/html",
	json: "application/json",
	md: "text/markdown",
	pdf: "application/pdf",
	pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
	txt: "text/plain",
	xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
	zip: "application/zip",
};

/** The formats WhatsApp plays as a voice note. */
export const VOICE_EXTENSIONS: ReadonlySet<string> = new Set(["ogg", "opus"]);

export function extensionOf(name: string): string {
	return /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase() ?? "";
}

/** A file as WhatsApp shows it best: photos, videos and sound in the chat, everything else as a document. */
export function outgoing(name: string, bytes: Uint8Array, caption?: string, voice = false): AnyMessageContent {
	const data = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	const extension = extensionOf(name);
	const said = caption ? { caption } : {};
	if (extension in IMAGES) return { image: data, mimetype: IMAGES[extension], ...said };
	if (extension in VIDEOS) return { video: data, mimetype: VIDEOS[extension], ...said };
	// Sound carries no caption: the bridge sends it as a message of its own.
	if (extension in AUDIO) return { audio: data, mimetype: AUDIO[extension], ptt: voice };
	return { document: data, fileName: name, mimetype: DOCUMENTS[extension] ?? "application/octet-stream", ...said };
}

/** `name` as a file name on any machine: no folders, no hidden file, nothing a shell would read. */
export function safeName(name: string): string {
	const safe = name
		.normalize("NFKD")
		.replace(/[^A-Za-z0-9._-]+/g, "_")
		.replace(/^[._]+/, "")
		.slice(-100);
	return safe === "" ? "file" : safe;
}
