/**
 * The input box as a frame like the tool frames: `›` before the text, Pi's working status in the top border (Pi puts
 * it there for an editor that embeds it), the context gauge at the left of the bottom border and the keys at its
 * right. Everything else (keys, autocomplete, paste, history) is Pi's `CustomEditor`.
 */

import { CustomEditor, type CustomEditorOptions, type KeybindingsManager, type Theme } from "@earendil-works/pi-coding-agent";
import {
	type EditorTheme,
	mixColors,
	type TUI,
	type TuiMouseEvent,
	type TuiMouseEventResult,
	truncateToWidth,
	visibleWidth,
} from "@earendil-works/pi-tui";

import type { FooterState } from "./footer.ts";
import { contextGauge } from "./footer-render.ts";
import { frameBottom, GLYPHS, paletteOf } from "./style.ts";

/** Columns left blank on each side, the margin the tool frames and the footer keep too. */
const MARGIN = 1;
/** Columns the frame takes left of the text (`│ › `) and right of it (` │`). */
const LEFT = 4;
const RIGHT = 2;
/** Cells of the context gauge. */
const GAUGE_CELLS = 10;
/** Columns the light along the top edge moves each second while Pi works. */
const LIGHT_SPEED = 40;
/** Columns of the light's tail behind its head, and of the glow ahead of it. */
const LIGHT_TAIL = 14;
const LIGHT_GLOW = 2;
/** How bright a cell of the light must be to count as its head. */
const HEAD_STRENGTH = 0.6;

/** The status Pi hands an editor that embeds it; Pi's package does not export its type. */
type Status = Parameters<CustomEditor["setWorkingStatusIndicator"]>[0];

export class FrameEditor extends CustomEditor {
	/** The bottom border last drawn, to find where the text ends and the autocomplete list starts. */
	private bottom: string | undefined;
	/** What Pi is doing (working, compacting, retrying), while it does it. */
	private status: Status;

	// Named apart from Editor's own fields (`theme`, `state`), which a parameter property would overwrite.
	constructor(
		tui: TUI,
		editorTheme: EditorTheme,
		keybindings: KeybindingsManager,
		options: CustomEditorOptions,
		private readonly lookTheme: () => Theme,
		private readonly footerState: FooterState,
	) {
		super(tui, editorTheme, keybindings, options);
	}

	override setWorkingStatusIndicator(indicator: Status): void {
		this.status = indicator;
		super.setWorkingStatusIndicator(indicator);
	}

	/**
	 * The top edge, `╭─` to `─╮`. While Pi works, its status is the title and a light runs along the edge, a bright
	 * head with a fading tail, so the box itself shows that Pi is busy.
	 */
	protected override renderTopBorder(width: number, hiddenLineCount: number): string {
		const total = width + LEFT + RIGHT;
		const room = Math.max(0, total - 6);
		const more = hiddenLineCount > 0 ? this.lookTheme().fg("muted", `↑ ${hiddenLineCount} more`) : "";
		const text = [this.status?.renderInBorder(Math.max(1, room)) ?? "", more].filter(Boolean).join("  ");
		const title = text && room > 0 ? ` ${truncateToWidth(text, room, GLYPHS.ellipsis)} ` : "";
		const titleStart = 2;
		const titleEnd = titleStart + visibleWidth(title);
		const lit = this.status ? this.light(total) : () => undefined;
		let line = "";
		// Cells out of the light are joined and colored once, to keep each frame small.
		let plain = "";
		for (let column = 0; column < total; column++) {
			if (column === titleStart) {
				line += this.borderColor(plain) + title;
				plain = "";
			}
			if (column >= titleStart && column < titleEnd) continue;
			const char = column === 0 ? GLYPHS.topLeft : column === total - 1 ? GLYPHS.topRight : GLYPHS.horizontal;
			const cell = lit(column, char);
			if (cell === undefined) plain += char;
			else {
				line += this.borderColor(plain) + cell;
				plain = "";
			}
		}
		return line + this.borderColor(plain);
	}

	/**
	 * Paints a cell of the edge under a light that crosses `total` columns and starts again, its place set by the
	 * clock; undefined for a cell the light does not reach.
	 */
	private light(total: number): (column: number, char: string) => string | undefined {
		const theme = this.lookTheme();
		const { rail, accent } = paletteOf(theme);
		const lap = total + LIGHT_TAIL + LIGHT_GLOW;
		const head = (((Date.now() / 1000) * LIGHT_SPEED) % lap) - LIGHT_GLOW;
		return (column, char) => {
			const distance = head - column;
			const strength =
				distance >= 0 ? Math.max(0, 1 - distance / LIGHT_TAIL) ** 2 : Math.max(0, 1 + distance / LIGHT_GLOW) ** 2;
			if (strength <= 0) return undefined;
			// The brightest cells thicken, so the head reads as a spark on the thin edge.
			const shown = char === GLYPHS.horizontal && strength > HEAD_STRENGTH ? GLYPHS.barFull : char;
			return theme.style(shown, { fg: mixColors(rail, accent, strength), bold: strength > HEAD_STRENGTH });
		};
	}

	protected override renderBottomBorder(width: number, hiddenLineCount: number): string {
		const theme = this.lookTheme();
		const model = this.footerState.snapshot();
		const more = hiddenLineCount > 0 ? theme.fg("muted", `↓ ${hiddenLineCount} more`) : "";
		const left = [contextGauge(model.context, theme, GAUGE_CELLS), more].filter(Boolean).join("  ");
		const keys = model.busy ? "esc stop · ⏎ queue" : "⏎ send · ⇧⏎ new line · / commands";
		this.bottom = frameBottom(left, theme.fg("muted", keys), width + LEFT + RIGHT, this.borderColor);
		return this.bottom;
	}

	override render(width: number): string[] {
		const inner = Math.max(1, width - 2 * MARGIN - LEFT - RIGHT);
		const lines = super.render(inner);
		const out: string[] = [];
		let section: "top" | "text" | "below" = "top";
		let first = true;
		for (const line of lines) {
			if (section === "top") {
				out.push(line);
				section = "text";
			} else if (section === "text" && line === this.bottom) {
				out.push(line);
				section = "below";
			} else if (section === "text") {
				const lead = first ? this.borderColor(GLYPHS.prompt) : " ";
				first = false;
				const fitted = truncateToWidth(line, inner, "", true);
				out.push(`${this.borderColor(GLYPHS.vertical)} ${lead} ${fitted} ${this.borderColor(GLYPHS.vertical)}`);
			} else {
				// The autocomplete list, under the text it completes.
				out.push(" ".repeat(LEFT) + line);
			}
		}
		return out.map((line) => " ".repeat(MARGIN) + line);
	}

	override handleMouse(event: TuiMouseEvent): TuiMouseEventResult | undefined {
		return super.handleMouse?.({ ...event, x: event.x - MARGIN - LEFT, width: Math.max(1, event.width - 2 * MARGIN - LEFT - RIGHT) });
	}
}
