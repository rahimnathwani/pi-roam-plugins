// The only parts of Baileys that reach WhatsApp's servers, so the tests can stand in for them by replacing this file.
//
// Named exports only: Pi loads Baileys with `require`, where its default export is not the function it is to `import`.
export { downloadMediaMessage, fetchLatestWaWebVersion, makeWASocket as connect } from "baileys";
