/**
 * Your sent messages, closer to the frames: `›` before the text, and the panel without the blank row Pi pads it with
 * above and below. Pi offers no hook for the panel's padding, so this wraps the `render` of Pi's `UserMessageComponent`
 * (exported by Pi); after `pi update`, check that a sent message still looks right (see the `pi-config` skill).
 */

import { UserMessageComponent } from "@earendil-works/pi-coding-agent";

import { GLYPHS } from "./style.ts";

/** Pi's marks around a message for terminals that jump between prompts (OSC 133); kept on the trimmed lines. */
const ZONE_START = "\x1b]133;A\x07";
const ZONE_END = "\x1b]133;B\x07\x1b]133;C\x07";
/** Set on the prototype once wrapped, so `/reload` does not wrap it twice. */
const WRAPPED = Symbol.for("look.userMessage.wrapped");

type Render = (this: UserMessageComponent, width: number) => readonly string[];

export function trimUserMessages(): void {
	const prototype = UserMessageComponent.prototype as unknown as { render: Render; [WRAPPED]?: true };
	if (prototype[WRAPPED]) return;
	const original = prototype.render;
	const trimmed = new WeakMap<readonly string[], string[]>();
	prototype.render = function (width) {
		const lines = original.call(this, width);
		// Pi's lines: a padding row, the text, a padding row, with the zone marks on the first and last.
		if (lines.length < 3) return lines;
		const cached = trimmed.get(lines);
		if (cached) return cached;
		const text = lines.slice(1, -1);
		text[0] = ZONE_START + text[0];
		text[text.length - 1] = ZONE_END + text[text.length - 1];
		trimmed.set(lines, text);
		return text;
	};
	prototype[WRAPPED] = true;
}

/** `›` before what you sent, like the input box, unless the message starts with markdown it would change. */
export function markPrompt(markdown: string): string {
	if (!markdown.trim() || /^\s*([-*+>|#]|\d+[.)]\s|```|~~~)/.test(markdown)) return markdown;
	return `${GLYPHS.prompt} ${markdown.trimStart()}`;
}
