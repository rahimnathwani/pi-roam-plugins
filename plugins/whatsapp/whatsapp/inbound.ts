// What a WhatsApp message says to the bridge. Pure: no connection, no storage, no decision on who may use an agent.
import {
	extractMessageContent,
	isJidGroup,
	isLidUser,
	isPnUser,
	jidDecode,
	type proto,
	toNumber,
	type WAMessage,
} from "baileys";
import { COMMANDS, type Command } from "../own.ts";

/** An account's two addresses, user parts only. WhatsApp uses the phone number or a "LID" that hides it. */
export interface Account {
	readonly phone?: string;
	readonly lid?: string;
}

export interface Attachment {
	readonly name: string;
	readonly bytes: number;
	/** Recorded in the chat, as opposed to an audio file someone sent. */
	readonly voice: boolean;
}

export interface Incoming {
	readonly id: string;
	/** The chat's address: a group's, or the other person's. */
	readonly chat: string;
	readonly group: boolean;
	readonly sender: Account;
	/** The name the sender gave themselves. Anyone can call themselves anything. */
	readonly name: string;
	/** Seconds since 1970. */
	readonly sentAt: number;
	/** Says something to the bot: in a private chat always, in a group by a mention or a reply to it. */
	readonly addressed: boolean;
	readonly text: string;
	/** Someone else's message this one replies to. */
	readonly quote?: { readonly sender: Account; readonly text: string };
	readonly attachment?: Attachment;
	readonly command?: Command;
	/** The chat's disappearing-message timer in seconds, which an answer has to follow. */
	readonly expiration?: number;
}

export function accountOf(...addresses: readonly (string | null | undefined)[]): Account {
	const user = (is: (jid: string | undefined) => boolean | undefined) => {
		const address = addresses.find((jid) => is(jid ?? undefined));
		return address ? jidDecode(address)?.user : undefined;
	};
	const phone = user(isPnUser);
	const lid = user(isLidUser);
	return { ...(phone ? { phone } : {}), ...(lid ? { lid } : {}) };
}

export function sameAccount(a: Account, b: Account): boolean {
	return (a.phone !== undefined && a.phone === b.phone) || (a.lid !== undefined && a.lid === b.lid);
}

/** Reads `message` as one to the bot `me`; undefined for what the bridge has no use for (its own, receipts, reactions). */
export function inbound(message: WAMessage, me: Account): Incoming | undefined {
	const { key } = message;
	const chat = key.remoteJid;
	if (!chat || !key.id || key.fromMe) return undefined;
	const group = isJidGroup(chat) === true;
	// Status posts, channels and broadcast lists are not chats with the bot.
	if (!group && !isPnUser(chat) && !isLidUser(chat)) return undefined;
	const sender = group ? accountOf(key.participant, key.participantAlt) : accountOf(chat, key.remoteJidAlt);
	if (sender.phone === undefined && sender.lid === undefined) return undefined;

	const content = extractMessageContent(message.message);
	const read = content && bodyOf(content);
	if (!read) return undefined;
	const { context, attachment } = read;
	const mentioned = (context?.mentionedJid ?? []).some((jid) => sameAccount(accountOf(jid), me));
	const quoted = accountOf(context?.participant);
	const repliesToMe = context?.stanzaId != null && sameAccount(quoted, me);
	const text = (mentioned ? withoutMention(read.text, me) : read.text).trim();
	const quotedContent = context?.quotedMessage && extractMessageContent(context.quotedMessage);
	const quotedText = quotedContent && !repliesToMe ? bodyOf(quotedContent)?.text.trim() : undefined;
	const command = attachment ? undefined : commandOf(text);
	return {
		id: key.id,
		chat,
		group,
		sender,
		name: message.pushName ?? "",
		sentAt: toNumber(message.messageTimestamp),
		addressed: !group || mentioned || repliesToMe,
		text,
		...(quotedText ? { quote: { sender: quoted, text: quotedText } } : {}),
		...(attachment ? { attachment } : {}),
		...(command ? { command } : {}),
		...(context?.expiration ? { expiration: context.expiration } : {}),
	};
}

interface Body {
	readonly text: string;
	readonly context?: proto.IContextInfo | null;
	readonly attachment?: Attachment;
}

function bodyOf(content: proto.IMessage): Body | undefined {
	const media = (
		part: { fileLength?: number | { toNumber(): number } | null; contextInfo?: proto.IContextInfo | null },
		name: string,
		text = "",
		voice = false,
	): Body => ({
		text,
		context: part.contextInfo,
		attachment: { name, bytes: toNumber(part.fileLength as Parameters<typeof toNumber>[0]), voice },
	});
	if (content.conversation) return { text: content.conversation };
	if (content.extendedTextMessage)
		return { text: content.extendedTextMessage.text ?? "", context: content.extendedTextMessage.contextInfo };
	if (content.imageMessage)
		return media(
			content.imageMessage,
			`photo.${extension(content.imageMessage.mimetype, "jpg")}`,
			content.imageMessage.caption ?? "",
		);
	if (content.videoMessage)
		return media(
			content.videoMessage,
			`video.${extension(content.videoMessage.mimetype, "mp4")}`,
			content.videoMessage.caption ?? "",
		);
	if (content.audioMessage) {
		const voice = content.audioMessage.ptt === true;
		const name = `${voice ? "voice" : "audio"}.${extension(content.audioMessage.mimetype, "ogg")}`;
		return media(content.audioMessage, name, "", voice);
	}
	if (content.documentMessage) {
		const { fileName, title, mimetype, caption } = content.documentMessage;
		return media(content.documentMessage, fileName || title || `file.${extension(mimetype, "bin")}`, caption ?? "");
	}
	if (content.stickerMessage) return media(content.stickerMessage, "sticker.webp");
	const place = content.locationMessage ?? content.liveLocationMessage;
	if (place) {
		const named = content.locationMessage;
		const label = [named?.name, named?.address].filter(Boolean).join(", ");
		return {
			text: `[location: ${place.degreesLatitude}, ${place.degreesLongitude}${label ? ` (${label})` : ""}]`,
			context: place.contextInfo,
		};
	}
	const cards = content.contactMessage ? [content.contactMessage] : content.contactsArrayMessage?.contacts;
	if (cards)
		return {
			text: cards.map(contactText).join("\n"),
			context: (content.contactMessage ?? content.contactsArrayMessage)?.contextInfo,
		};
	return undefined;
}

function contactText({ displayName, vcard }: proto.Message.IContactMessage): string {
	const numbers = [...(vcard ?? "").matchAll(/^(?:item\d+\.)?TEL[^:\r\n]*:(.+)$/gim)].map((match) => match[1].trim());
	return `[contact: ${[displayName, ...numbers].filter(Boolean).join(", ")}]`;
}

const EXTENSIONS: Readonly<Record<string, string>> = {
	jpeg: "jpg",
	mpeg: "mp3",
	plain: "txt",
	quicktime: "mov",
	"x-wav": "wav",
};

/** The file extension of a media type: `audio/ogg; codecs=opus` is `ogg`. */
function extension(type: string | null | undefined, otherwise: string): string {
	const subtype = /^[a-z]+\/([a-z0-9-]+)\s*(?:;|$)/i.exec(type ?? "")?.[1]?.toLowerCase();
	return subtype === undefined ? otherwise : (EXTENSIONS[subtype] ?? subtype);
}

/** A mention is written as `@` and the mentioned account's number, whatever name the phone shows. */
function withoutMention(text: string, me: Account): string {
	const users = [me.phone, me.lid].filter((user) => user !== undefined);
	return text.replace(new RegExp(`@(?:${users.join("|")})(?!\\d)[^\\S\\n]?`, "g"), "");
}

/** `/new`, `/stop`, …; `stop` also as a bare word, for whoever needs it in a hurry. */
function commandOf(text: string): Command | undefined {
	const typed = text.toLowerCase();
	return COMMANDS.find((command) => typed === `/${command}`) ?? (typed === "stop" ? "stop" : undefined);
}
