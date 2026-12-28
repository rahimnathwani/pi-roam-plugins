// What the keys do while the player has the focus. A person can change them, and Cmd+K lists them.
import type { Command } from "@earendil-works/pi-roam/v1/web";
import { messages } from "./messages.ts";
import { walkthroughsPlugin } from "./plugin.ts";

export const PlayCommand: Command = {
	id: walkthroughsPlugin.id("play"),
	title: messages.message("playOrPause"),
	keys: ["space", "k"],
};
export const NextCommand: Command = {
	id: walkthroughsPlugin.id("next"),
	title: messages.message("next"),
	keys: ["right"],
};
export const PreviousCommand: Command = {
	id: walkthroughsPlugin.id("previous"),
	title: messages.message("previous"),
	keys: ["left"],
};

export const PLAYER_COMMANDS = [PlayCommand, NextCommand, PreviousCommand];
