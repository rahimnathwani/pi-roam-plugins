// What a WhatsApp message says to the bridge.
import assert from "node:assert/strict";
import { it } from "node:test";
import type { proto, WAMessage } from "baileys";
import { type Incoming, inbound } from "../whatsapp/inbound.ts";

const ME = { phone: "15550001111", lid: "900" };
const GROUP = "120363@g.us";

function read(message: proto.IMessage, key: Partial<WAMessage["key"]> = {}): Incoming | undefined {
	return inbound(
		{
			key: { id: "1", remoteJid: "447700900123@s.whatsapp.net", fromMe: false, ...key },
			message,
			messageTimestamp: 1000,
			pushName: "Ann",
		} as WAMessage,
		ME,
	);
}
const inGroup = (message: proto.IMessage) =>
	read(message, { remoteJid: GROUP, participant: "77@lid", participantAlt: "447700900123@s.whatsapp.net" });

it("knows a sender by phone number and LID, whichever comes first", () => {
	assert.deepEqual(read({ conversation: "hi" })?.sender, { phone: "447700900123" });
	assert.deepEqual(inGroup({ conversation: "hi" })?.sender, { phone: "447700900123", lid: "77" });
	assert.deepEqual(
		read({ conversation: "hi" }, { remoteJid: "77@lid", remoteJidAlt: "447700900123:4@s.whatsapp.net" })?.sender,
		{ phone: "447700900123", lid: "77" },
	);
});

it("ignores its own messages, status posts, channels and what isn't a message", () => {
	assert.equal(read({ conversation: "hi" }, { fromMe: true }), undefined);
	assert.equal(read({ conversation: "hi" }, { remoteJid: "status@broadcast", participant: "77@lid" }), undefined);
	assert.equal(read({ conversation: "hi" }, { remoteJid: "123@newsletter" }), undefined);
	assert.equal(read({ conversation: "hi" }, { remoteJid: GROUP }), undefined, "a group message of nobody");
	assert.equal(read({ reactionMessage: { text: "👍" } }), undefined);
	assert.equal(read({ protocolMessage: { type: 0 } }), undefined);
});

it("is addressed in a group by a mention of either address, or a reply", () => {
	assert.equal(inGroup({ conversation: "hello all" })?.addressed, false);
	for (const [user, jid] of [
		["900", "900@lid"],
		["15550001111", "15550001111@s.whatsapp.net"],
	]) {
		const input = inGroup({
			extendedTextMessage: { text: `hey @${user} what's up`, contextInfo: { mentionedJid: [jid] } },
		});
		assert.equal(input?.addressed, true);
		assert.equal(input?.text, "hey what's up");
	}
	const reply = inGroup({
		extendedTextMessage: {
			text: "and?",
			contextInfo: { stanzaId: "0", participant: "900:3@lid", quotedMessage: { conversation: "My answer" } },
		},
	});
	assert.equal(reply?.addressed, true);
	assert.equal(reply?.quote, undefined, "its own words need no quoting");
});

it("isn't addressed by a mention of someone else, or by typing the number without a mention", () => {
	const other = { text: "@9001 hi", contextInfo: { mentionedJid: ["9001@lid"] } };
	assert.equal(inGroup({ extendedTextMessage: other })?.addressed, false);
	assert.equal(inGroup({ conversation: "@900 hi" })?.addressed, false);
});

it("leaves another account's mention alone when its number starts with the bot's", () => {
	const text = "@900 ask @9001";
	const input = inGroup({ extendedTextMessage: { text, contextInfo: { mentionedJid: ["900@lid", "9001@lid"] } } });
	assert.equal(input?.text, "ask @9001");
});

it("quotes the message of someone else it replies to", () => {
	const input = read({
		extendedTextMessage: {
			text: "is this true?",
			contextInfo: {
				stanzaId: "0",
				participant: "447700900456@s.whatsapp.net",
				quotedMessage: { imageMessage: { caption: "The moon is cheese" } },
			},
		},
	});
	assert.deepEqual(input?.quote, { sender: { phone: "447700900456" }, text: "The moon is cheese" });
});

it("reads commands with a slash, and stop without", () => {
	const command = (text: string) => read({ conversation: text })?.command;
	assert.equal(command("/new"), "new");
	assert.equal(command(" /STATUS "), "status");
	assert.equal(command("Stop"), "stop");
	assert.equal(command("new"), undefined);
	assert.equal(command("help"), undefined);
	assert.equal(command("/new shoes"), undefined);
	assert.equal(
		inGroup({ extendedTextMessage: { text: "@900 /new", contextInfo: { mentionedJid: ["900@lid"] } } })?.command,
		"new",
	);
	assert.equal(read({ imageMessage: { caption: "stop" } })?.command, undefined, "a photo is no command");
});

it("names attachments, and tells a voice note from an audio file", () => {
	const attachment = (message: proto.IMessage) => read(message)?.attachment;
	assert.deepEqual(attachment({ audioMessage: { ptt: true, mimetype: "audio/ogg; codecs=opus", fileLength: 9 } }), {
		name: "voice.ogg",
		bytes: 9,
		voice: true,
	});
	assert.equal(attachment({ audioMessage: { mimetype: "audio/mpeg" } })?.name, "audio.mp3");
	assert.equal(attachment({ imageMessage: { mimetype: "image/jpeg" } })?.name, "photo.jpg");
	assert.equal(attachment({ documentMessage: { fileName: "Q3 report.pdf" } })?.name, "Q3 report.pdf");
	assert.equal(attachment({ stickerMessage: {} })?.name, "sticker.webp");
	const captioned = {
		documentWithCaptionMessage: { message: { documentMessage: { fileName: "a.txt", caption: "see" } } },
	};
	assert.equal(read(captioned)?.text, "see");
	assert.equal(attachment(captioned)?.name, "a.txt");
});

it("writes out places and contacts, and passes on the disappearing-message timer", () => {
	assert.equal(
		read({ locationMessage: { degreesLatitude: 51.5, degreesLongitude: -0.12, name: "Big Ben" } })?.text,
		"[location: 51.5, -0.12 (Big Ben)]",
	);
	const vcard = "BEGIN:VCARD\nFN:Bob\nitem1.TEL;type=CELL;waid=447700900456:+44 7700 900456\nEND:VCARD";
	assert.equal(read({ contactMessage: { displayName: "Bob", vcard } })?.text, "[contact: Bob, +44 7700 900456]");
	const input = read({ extendedTextMessage: { text: "hi", contextInfo: { expiration: 86400 } } });
	assert.equal(input?.expiration, 86400);
});
