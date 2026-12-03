/**
 * Your sent messages as the mockup draws them: a band one shade off the background, inset like the frames, with an
 * accent `›` before the text and one row of the band above and below it, so it reads as the prompt it was. Pi offers no hook to draw a user message, so this replaces
 * the `render` of Pi's `UserMessageComponent` (exported by Pi) and reads the fields Pi gives it (`text`,
 * `markdownTheme`, `outputPad`). After `pi update`, check that a sent message still looks right (`pi-config` skill).
 */

import { type Theme, UserMessageComponent } from "@earendil-works/pi-coding-agent";
import { Markdown, type MarkdownTheme, visibleWidth } from "@earendil-works/pi-tui";

import { GLYPHS, panelColor } from "./style.ts";

/** Pi's marks around a message for terminals that jump between prompts (OSC 133). */
const ZONE_START = "\x1b]133;A\x07";
const ZONE_END = "\x1b]133;B\x07\x1b]133;C\x07";

type Fields = { text: string; markdownTheme: MarkdownTheme; outputPad: number };
type Drawn = { width: number; text: string; colors: object; lines: string[] };

/** Replaces how Pi draws a sent message; each session start replaces it again, with that session's theme. */
export function drawUserMessages(theme: () => Theme): void {
	const prototype = UserMessageComponent.prototype as unknown as { render(width: number): readonly string[] };
	const drawn = new WeakMap<object, Drawn>();
	prototype.render = function (this: UserMessageComponent & Fields, width: number) {
		const current = theme();
		const last = drawn.get(this);
		if (last && last.width === width && last.text === this.text && last.colors === current.colors) return last.lines;
		const pad = this.outputPad ?? 1;
		const panel = panelColor(current);
		const fill = (text: string) => current.style(text, { bg: panel });
		// The band spans the frames' width: Pi's padding on each side, then `› ` and one column on the right inside.
		const band = Math.max(6, width - 2 * pad);
		const room = band - 4;
		const markdown = new Markdown(this.text, 0, 0, this.markdownTheme, {
			color: (content) => current.fg("text", content),
			bgColor: fill,
		});
		const rows = markdown.render(room).map((row, index) => {
			const lead = index === 0 ? current.style(GLYPHS.prompt, { fg: current.colors.accent, bg: panel, bold: true }) : fill(" ");
			const rest = fill(" ".repeat(Math.max(0, room - visibleWidth(row)) + 1));
			return `${" ".repeat(pad)}${fill(" ")}${lead}${fill(" ")}${row}${rest}`;
		});
		// The band's own rows above and below the text.
		const edge = `${" ".repeat(pad)}${fill(" ".repeat(band))}`;
		rows.unshift(edge);
		rows.push(edge);
		if (rows.length) {
			rows[0] = ZONE_START + rows[0];
			rows[rows.length - 1] = ZONE_END + rows[rows.length - 1];
		}
		drawn.set(this, { width, text: this.text, colors: current.colors, lines: rows });
		return rows;
	};
}
