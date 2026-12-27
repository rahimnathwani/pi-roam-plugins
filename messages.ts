// The texts people read on the page.
import { whatsappPlugin } from "./plugin.ts";

export const messages = whatsappPlugin.messages({
	en: {
		kindTitle: "WhatsApp number",
		tickRead: "Read",
		tickEdit: "Edit",

		statusOff: "Switched off",
		statusUnlinked: "Not linked yet",
		statusLinking: "Waiting for the phone…",
		statusConnecting: "Connecting to WhatsApp…",
		statusConnected: (number: string) => `Connected as +${number}`,
		statusRestricted: (number: string) => `+${number} is restricted by WhatsApp`,

		ownerTitle: "Who is it for?",
		ownerBody:
			"Enter your own WhatsApp number, the one you will write from. Pi answers you and, until you say otherwise, nobody else.",
		ownerPlaceholder: "Your number, such as +44 7700 900123",
		ownerInvalid: "Enter the number with its country code.",
		save: "Save",

		linkTitle: "Link Pi’s own number",
		linkBody:
			"Pi needs a WhatsApp number of its own: a second SIM or a virtual number, set up in WhatsApp on a phone. Don’t use your personal number.",
		linkRisk:
			"This is not an official WhatsApp connection, and WhatsApp may restrict or ban numbers that use one. Agents on this Pi’s own machine could also get at the linked account.",
		linkQr: "Show a QR code",
		linkCode: "Use a code instead",
		codePlaceholder: "The number you are linking",
		codeAsk: "Get a code",
		back: "Back",

		scanTitle: "Scan this with the phone you are linking",
		scanBody:
			"In WhatsApp on that phone, open Settings, then Linked devices, and tap Link a device. The code renews itself.",
		scanLabel: "QR code that links a phone to Pi",
		typeTitle: "Enter this code on the phone you are linking",
		typeBody:
			"In WhatsApp on that phone, open Settings, then Linked devices, tap Link a device, and choose Link with phone number instead.",
		waiting: "Asking WhatsApp for a code…",
		cancel: "Cancel",

		connectingTitle: "Connecting to WhatsApp…",
		offTitle: "This number is switched off",
		switchOn: "Switch on",
		tryAgain: "Try again",
		linkAgain: "Link again",
		failedTitle: "WhatsApp is not connected",
		failedLoggedOut:
			"The number was removed from WhatsApp’s linked devices. Link it again to go on; groups and sessions are kept.",
		failedReplaced:
			"The same login connected from somewhere else. Is another Pi running with a copy of this one’s data?",
		failedRefused: "WhatsApp refused this number. It may have been banned: open WhatsApp on its phone to see.",
		failedOutdated: "WhatsApp no longer accepts this version of the plugin. Update the plugin, then try again.",
		failedExpired: "Nobody used the code in time.",
		failedSecret: "Pi can’t open the saved login. Unlink the number and link it again.",
		failedError: "The connection to WhatsApp failed. Pi’s log says why.",

		readyTitle: "All set",
		readyBody: (number: string) =>
			`Send a WhatsApp message to +${number} from your own phone. /help lists what else it understands.`,
		openChat: "Open the chat",
		restricted:
			"WhatsApp is restricting this number for now, so answers may not arrive. Open WhatsApp on its phone for details.",
		ownNumber:
			"Pi is linked to the same number you write from, so it can’t tell your messages from its own. Link a separate number.",

		ownerNotFound: (number: string) =>
			`WhatsApp has no account with your number, +${number}. Check it, and change it at the end of this page.`,

		chats: "Chats",
		direct: "Your private chat",
		directHint: "The name opens its session.",
		directEmpty: "Starts with your first message.",
		groups: "Groups",
		groupsEmpty: "Add the number to a WhatsApp group and it appears here, switched off.",
		groupsHint: "Pi answers in a group when it is mentioned or replied to. It isn’t sent the other messages.",
		everyone: (group: string) => `Answer everyone in ${group}`,
		everyoneHint: "Off, Pi answers only you. On, anyone in the group can use its tools and see its answers.",

		speech: "Voice notes",
		speechBody:
			"Pi can read voice notes as text through a transcription server with OpenAI’s API: OpenAI, Groq, or one of your own. Without one, agents get the recording only.",
		speechUrl: "Server address, such as https://api.openai.com/v1",
		speechModel: "Model, such as whisper-1",
		speechKey: "API key, if it needs one",
		speechKeySaved: "API key (saved; leave empty to keep it)",
		speechSetUp: "Set up transcription",
		speechChange: "Change",
		speechRemove: "Stop transcribing",

		number: "Number",
		owner: "Your number",
		changeOwner: "Change your number",
		enabled: "Connected to WhatsApp",
		enabledHint: "Off, Pi reads and answers nothing. The number stays linked.",
		unlink: "Unlink this number",
		unlinkHint: "If Pi isn’t connected, also remove it under Linked devices on the phone.",
	},
});
