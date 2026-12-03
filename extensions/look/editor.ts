/**
 * The input box as a frame like the tool frames: `›` before the text, Pi's working status in the top border (Pi puts
 * it there for an editor that embeds it), the context gauge at the left of the bottom border and the keys at its
 * right. Everything else (keys, autocomplete, paste, history) is Pi's `CustomEditor`.
 */

import { CustomEditor, type CustomEditorOptions, type KeybindingsManager, type Theme } from "@earendil-works/pi-coding-agent";
import { type EditorTheme, type TUI, type TuiMouseEvent, type TuiMouseEventResult, truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";

import type { FooterState } from "./footer.ts";
import { contextGauge } from "./footer-render.ts";
import { frameBottom, GLYPHS } from "./style.ts";

/** Columns left blank on each side, the margin the tool frames and the footer keep too. */
const MARGIN = 1;
/** Columns the frame takes left of the text (`│ › `) and right of it (` │`). */
const LEFT = 4;
const RIGHT = 2;
/** Cells of the context gauge. */
const GAUGE_CELLS = 10;

export class FrameEditor extends CustomEditor {
	/** The bottom border last drawn, to find where the text ends and the autocomplete list starts. */
	private bottom: string | undefined;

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

	protected override renderTopBorder(width: number, hiddenLineCount: number): string {
		const edge = super.renderTopBorder(width, hiddenLineCount);
		return this.borderColor(GLYPHS.topLeft + GLYPHS.horizontal.repeat(3)) + edge + this.borderColor(GLYPHS.horizontal + GLYPHS.topRight);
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
				const fitted = truncateToWidth(line, inner, "");
				const pad = " ".repeat(Math.max(0, inner - visibleWidth(fitted)));
				out.push(`${this.borderColor(GLYPHS.vertical)} ${lead} ${fitted}${pad} ${this.borderColor(GLYPHS.vertical)}`);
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
