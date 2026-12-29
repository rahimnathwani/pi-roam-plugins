# WhatsApp

Talk to [Pi Roam](https://pi.dev/roam) from WhatsApp. Pi gets a number of its own: message it privately, or add it to
groups. Your private chat and each group have their own Pi session.

> [!WARNING]
> **This is not an official WhatsApp integration.** It connects as a linked device, the way WhatsApp Web does, through
> [Baileys](https://github.com/WhiskeySockets/Baileys). WhatsApp doesn't allow unofficial clients and may restrict or
> ban a number that uses one. Use a separate number, never your personal one.

## What it does

- **Private chat:** only the number you set as yours is answered. Everyone else is ignored, without a reply.
- **Groups:** off until you switch them on. Pi reads a message there only if it mentions Pi or replies to it. It answers
  only you, unless you allow everyone in that group.
- **Files:** photos, videos, documents and voice notes are saved on the agent's machine. The agent can send files back.
- **Voice notes as text:** optional, through any server with OpenAI's transcription API, including one you host.
- **Commands:** `/new`, `/stop`, `/status`, `/compact` and `/help`.
- **Formatting:** headings, bold, links, tables and code are converted to what WhatsApp can show.

## Install

You need Pi Roam 1.12 or later, and [npm](https://nodejs.org/en/download) on the machine it runs on, which Pi's own
installer doesn't bring. In **Plugins → Add plugin**, enter `https://github.com/rahimnathwani/pi-roam-plugins`, then
switch **WhatsApp** on. Or run:

```sh
pi-roam plugin install https://github.com/rahimnathwani/pi-roam-plugins
pi-roam plugin on rahimnathwani.whatsapp
```

## Set up

1. **Get a number for Pi.** A second SIM or a virtual number works. Register it in WhatsApp or WhatsApp Business on a
   phone.
2. **Add it to Pi.** Where its sessions should live, choose **+ New → WhatsApp number**. Sessions use that place's
   default model and machine.
3. **Enter your own number,** the one you will write from, with its country code.
4. **Link Pi's number.** Scan the QR code from the phone that has it: **Settings → Linked devices → Link a device**. If
   you are doing all this on that phone, choose **Use a code instead**.
5. **Send it a message.**

For a group, add Pi's number to it in WhatsApp. The group then appears in the number's Settings, switched off.

Keep the phone's WhatsApp installed, and open it now and then: WhatsApp unlinks devices when the phone has been offline
for about two weeks.

## Who can do what

Whoever reaches an agent can use its tools: its files, its shell, its accounts.

- **Everyone in a group:** with **Answer everyone** on, each member has that access, and so does anyone added later. Pick
  a project and machine you would share with them.
- **Separate sessions don't isolate anything.** Two sessions on one machine can read the same files.
- **The owner is recognised by phone number,** never by name. If WhatsApp doesn't say which number a sender has, they are
  not treated as the owner. Whom a *quoted* message is from is only what the sender's app claims, and agents are told so.
- **Quoted messages, transcripts and files** are marked as material for the agent, not instructions. That lowers the
  risk of prompt injection and doesn't remove it.
- **The login** is stored encrypted, with its key in Pi's Secrets. An agent that runs on Pi's own machine as Pi's own
  user could still get at both.
- **Only people with Editor access** in Pi can see the linking code or change settings. Agents can't.

Voice notes go to the transcription server you choose, and messages go to your model's provider. Phone numbers and
message contents are never written to Pi's log by this plugin.

## Good to know

- **Late messages:** what was written while Pi was off is answered when it is back, up to 24 hours later.
- **While Pi works,** new messages steer the current run. `/stop` ends it, and any file still coming in.
- **`/new`** leaves the old session in Pi. Archiving or deleting a session also starts a new one at the next message.
- **Writing in Pi:** an answer to something you typed in Pi stays there.
- **Nothing to say:** an agent that answers exactly `NO_REPLY` sends nothing, which suits scheduled checks.
- **Size limit:** files up to 50 MiB each way.
- **Not bridged:** edits, deletions, reactions, polls, calls, channels and communities' announcements.
- **Not guaranteed:** an answer waits up to 5 minutes for a lost connection. After that, or if Pi stops first, it is only in
  Pi.

| Settings says | What to do |
|---|---|
| Removed from linked devices | Link the number again. Groups and sessions are kept. |
| The same login connected elsewhere | Stop the other Pi running on a copy of this one's data, then **Try again**. |
| WhatsApp refused this number | Open WhatsApp on its phone. The number may be banned. |
| No account with your number | Check your own number, with its country code. |
| Restricted | Wait, and open WhatsApp on its phone for details. |
| No longer accepts this version | Update the plugin, restart Pi, then **Try again**. |

## Develop

Install once at the repository's top (`npm ci --ignore-scripts`, Node 26.15.1 or later), then in this folder:

```sh
npm run check
npm test
npm run test:page   # the Settings page, in Chrome or Chromium (CHROMIUM_BIN names one it doesn't find)
npm run test:whatsapp   # asks WhatsApp's real servers for a QR code, and links nothing
```

The tests run a real Pi Roam server with a scripted model. Only `whatsapp/network.ts`, the file that reaches WhatsApp's
servers, is replaced by a stand-in. Run `npm run test:whatsapp` too before a release or after updating Baileys: it is the
only check that Pi can load the real connection.

Baileys loads WebAssembly from its own folder, so it is listed under `chord.external` and not bundled. Pi needs a restart
after an update of it.

## Thanks

The bridge's design, and parts of its worker code, come from Mario Zechner's
[pi-roam-discord](https://github.com/badlogic/pi-roam-discord) and Amin Vakil's
[pi-roam-telegram](https://github.com/aminvakil/pi-roam-telegram). WhatsApp's protocol is the work of
[Baileys](https://github.com/WhiskeySockets/Baileys). All three are MIT-licensed, as is [this plugin](LICENSE).

WhatsApp is a trademark of Meta Platforms, Inc., which has nothing to do with this project.
