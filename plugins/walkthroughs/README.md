# Walkthroughs

Agents in [Pi Roam](https://pi.dev/roam) explain code and ideas in short slides with a voice. The voice points at what it
talks about: lines of code, words, a box in a diagram. The player sits beside the chat, and you can stop it to ask.

Ask for one in your own words: *"Walk me through how a request is authenticated"*, or *"Explain this branch as a
walkthrough"*.

## What it does

- **Starts at once:** ask, and it opens and speaks within a few seconds, before the agent has read anything. The agent
  writes the rest while you watch.
- **Shows pictures:** drawings of things, cut open where that helps, and diagrams and charts of the rest. Their parts and
  names appear as the voice comes to them.
- **Shows the real code:** the lines of a file are copied into the slide, with their numbers. They stay as they were, and
  can be read when the machine is off.
- **Reads along:** the narration is on the page with the current word marked. Click a word to play from there.
- **Takes questions:** the chat button stops the voice and asks the session's agent about the slide and the passage you
  were at. It answers in the chat, and can change or add a slide.
- **Speaks code:** `HF_HUB_OFFLINE`, `src/app/main.go`, `a == b`, `5ms` and `O(n log n)` are said as a developer says them.
- **Keeps the voice on your server:** speech is made by [Kokoro](https://huggingface.co/hexgrad/Kokoro-82M), on the
  processor. No account, no key, and no text sent anywhere for it.

Slides can hold drawings, Mermaid diagrams, Markdown, tables, maths, diffs and code.

## Install

You need Pi Roam 1.12 or later, and [npm](https://nodejs.org/en/download) on the machine it runs on, which Pi's own
installer doesn't bring. In **Plugins → Add plugin**, enter `https://github.com/rahimnathwani/pi-roam-plugins`, then
switch **Walkthroughs** on. Or run:

```sh
pi-roam plugin install https://github.com/rahimnathwani/pi-roam-plugins
pi-roam plugin on rahimnathwani.walkthroughs
```

- **Packages:** about 300 MB, nearly all of it ONNX Runtime, which brings its files for every system.
- **The voice:** another 95 MB, downloaded from Hugging Face when the first slide is written and kept in Pi's cache.
- **Memory:** about half a gigabyte while it speaks, freed two minutes later.
- **Systems:** Linux with glibc (x64, arm64), macOS on Apple silicon, and Windows. Alpine Linux and Intel Macs have no
  build of ONNX Runtime.

## Watching

| | Key |
|---|---|
| Play or pause | <kbd>Space</kbd> or <kbd>K</kbd> |
| Next or previous slide | <kbd>→</kbd> <kbd>←</kbd> |

The keys work while the player has the focus, and can be changed in Pi's Settings. The menu that shows the speed also has
the voices. The speed is yours, on this device. The voice belongs to the walkthrough: another one says every slide again.

## How it starts so fast

Your message is enough for a title: *"Make a walkthrough of how the job queue works"* gives "How the job queue works",
which is shown and said at once. Meanwhile a second, short request to the session's model writes the next half minute:
why the subject matters, and what is surprising about it. The session's agent takes over from there. When it needs longer,
further short requests add two slides at a time, up to eight: a comparison, a word you will need.

- **What counts:** "a walkthrough of …", or a message that begins with "walk me through …". When you mention a walkthrough
  in another way, the model decides whether you asked for one, which takes a few seconds longer.
- **What it costs:** one to five more requests to the same model, each with the end of the conversation (4,000 characters)
  and about 1,000 tokens of answer. One that isn't answered within a second and a half is sent twice. They are counted in
  the session's cost.
- **How far to trust it:** the first slides are written before anything has been read. They are told to stay with what is
  well known and not to guess about your project, but a small model can still be wrong. The agent's own slides follow.
- **Thinking:** while you are about to run out of slides, the agent answers without thinking first, or at the model's
  "low" level where it can't, whatever the session is set to. Once it is ahead of you, your setting holds again.
- **Sound without a press:** browsers allow it on a page you have used. One that doesn't shows the first slide, and waits
  for **Play**.

## Drawings

An agent writes a drawing as an `svg` block with a group for each part, named by its id: `<g id="wax-pool">`. The player
labels it "Wax pool", at the side, with a line to where that part can be seen. Only shapes, colors and gradients are kept:
no scripts, styles, links, pictures or text. A drawing stands on light paper in the dark theme too, since models choose
colors for paper.

How good drawings are depends on the model. They are simple, and show how a thing works better than how it looks.

## Who can do what

- **Watching and asking:** whoever can see the walkthrough can watch. A question goes to the session's agent as a message
  from you, so asking takes the right to write in that session.
- **What a slide shows is for everyone who sees it.** Code copied into a slide can be read by people who can't reach the
  machine it came from. Look at a walkthrough before you share it.

## Good to know

- **English only.** The voice reads other languages in Latin letters as if they were English, and passes over words in
  other scripts.
- **Names it doesn't know** are sounded out, and sometimes wrong. Ask the agent to spell one as it sounds.
- **No video file:** a walkthrough plays in Pi, and can't be exported yet.
- **200 slides** at most, and 200 lines of code on each.

| The player says | What to do |
|---|---|
| The voice could not be downloaded | Pi's server needs to reach `huggingface.co`. It tries again every five minutes, or at once with **Try again**. |
| The voice for this slide could not be made | **Try again**. If it stays, Pi's log says why. |

## Develop

Install once at the repository's top (`npm ci --ignore-scripts`, Node 26.15.1 or later), then in this folder:

```sh
npm run check
npm test
npm run test:page    # the player, in Chrome or Chromium (CHROMIUM_BIN names one it doesn't find)
npm run test:voice   # the real voice: downloads it, unless KOKORO_FOLDER names a folder that has it
```

The tests run a real Pi Roam server. Only the voice is a stand-in, which hums a word every quarter of a second.

| Folder or file | What is in it |
|---|---|
| `contract.ts`, `store.ts`, `server.ts` | The walkthrough as a thing in Pi, and where it is kept |
| `narrator.ts`, `voice/` | The queue of slides to be said, and the process that says them |
| `voice/english/` | English to phonemes: the dictionary, numbers, units, and how code is read |
| `asking.ts`, `opening.ts`, `opening-script.ts` | How a walkthrough begins with the request |
| `drawing.ts`, `drawing-view.tsx`, `label-places.ts` | Drawings: what is read of one, and how it is shown |
| `guide.ts`, `pictures.ts`, `worker.ts` | What agents are told and can do |
| `walkthrough-view.tsx`, `player.ts`, `pointer.tsx`, `build-up.ts` | The player |

`node tools/build-dictionary.ts` writes the dictionary again from its source.

## Thanks

- **[Kokoro](https://github.com/hexgrad/kokoro)** by hexgrad is the voice, and
  **[misaki](https://github.com/hexgrad/misaki)** the source of the dictionary and of the rules for small words. Both are
  under the Apache License 2.0.
- **[LAME](https://lame.sourceforge.io)** makes the MP3s, through
  [wasm-media-encoders](https://github.com/arseneyr/wasm-media-encoders).
- **[Pele](https://www.npmjs.com/package/pele)** checks the diagrams, and is what Pi draws them with.

[MIT](LICENSE), and [NOTICE](NOTICE) for what comes from others.
