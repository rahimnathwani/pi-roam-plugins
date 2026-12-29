# Pi Roam plugins

Plugins for [Pi Roam](https://pi.dev/roam), in one repository. Add it once, then switch on the ones you want: all are off
to begin with.

| Plugin | ID | What it does |
|---|---|---|
| [WhatsApp](plugins/whatsapp/README.md) | `rahimnathwani.whatsapp` | Gives Pi a WhatsApp number of its own, for a private chat, groups, files and voice notes. |
| [Walkthroughs](plugins/walkthroughs/README.md) | `rahimnathwani.walkthroughs` | Agents explain code and ideas in slides with a voice, played beside the chat. |

## Install

You need Pi Roam 1.12 or later, and npm on the machine it runs on: Pi fetches a plugin's packages with it, and Pi's own
installer doesn't bring it. npm comes with [Node](https://nodejs.org/en/download). Without it, Pi says
"installing its dependencies failed".

In **Plugins → Add plugin**, enter `https://github.com/rahimnathwani/pi-roam-plugins`, or run:

```sh
pi-roam plugin install https://github.com/rahimnathwani/pi-roam-plugins
pi-roam plugin on rahimnathwani.whatsapp
```

Pi installs the packages of every plugin here, including those that are off: about 300 MB, nearly all of it the runtime
of Walkthroughs' voice. Only the plugins you switch on run.

## Develop

Needs Node 26.15.1 or later.

```sh
npm ci --ignore-scripts
npm run check       # types, formatting and Pi's own plugin check, for every plugin
npm test
npm run test:page   # what a browser shows, in Chrome or Chromium
```

Add `-w plugins/whatsapp` to run one plugin's.

**To add a plugin,** make a folder in `plugins/` with:

- **`plugin.json`:** named `rahimnathwani.<folder>`, with `"default": "off"` and the same version as its `package.json`.
- **`package.json`:** its own dependencies, `@earendil-works/pi-roam` as a peer and dev dependency, and `check` and `test`
  scripts like WhatsApp's.
- **`README.md`, `CHANGELOG.md` and `LICENSE`.**

Run `npm install --ignore-scripts` at the top, and add a row to the table above.

## License

MIT. Each plugin's folder has its own `LICENSE`, which also credits the work it builds on.
