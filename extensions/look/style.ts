/**
 * The look's single source of glyphs, colors and frame pieces: the tool frames, the input box, the footer and the
 * questionnaire all draw with these, so a change here changes all of them.
 *
 * Every color is a token of the active theme, or a mix of two, so the look follows the `system` theme between light
 * and dark. Icons are Nerd Font ones, one cell wide.
 */

import { Theme } from "@earendil-works/pi-coding-agent";
import { type Color, mixColors, truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";

export const GLYPHS = {
	// frames
	topLeft: "╭",
	topRight: "╮",
	bottomLeft: "╰",
	bottomRight: "╯",
	horizontal: "─",
	vertical: "│",
	separator: "·",
	ellipsis: "…",
	prompt: "›",
	answer: "✦",
	// call status
	ok: "✓",
	error: "✗",
	running: "◌",
	// footer
	pi: "π",
	repo: "", //  octicons repo
	folder: "", //  folder
	branch: "", //  git branch
	commit: "", //  git commit
	bolt: "", //  speed
	clock: "", //  time to first token
	gauge: "", //  subscription quota
	thinking: "", //  thinking level
	session: "", //  session name
	warning: "", //  error reading git
	ahead: "⇡",
	behind: "⇣",
	staged: "●",
	modified: "✚",
	untracked: "…",
	conflicted: "✖",
	stash: "≡",
	clean: "✔",
	spinner: ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"],
	spark: ["▁", "▂", "▃", "▄", "▅", "▆", "▇", "█"],
	barFull: "━",
	barHalf: "╸",
	barEmpty: "─",
} as const;

export type Palette = {
	accent: Color;
	/** A second accent, for the project's name. */
	accent2: Color;
	text: Color;
	muted: Color;
	dim: Color;
	rail: Color;
	success: Color;
	warning: Color;
	error: Color;
	added: Color;
	removed: Color;
	hash: Color;
};

// Theme objects keep the same `colors` object until the theme or the terminal colors change.
const palettes = new WeakMap<object, Palette>();

export function paletteOf(theme: Theme): Palette {
	const colors = theme.colors;
	const cached = palettes.get(colors);
	if (cached) return cached;
	const palette: Palette = {
		accent: colors.accent,
		accent2: colors.mdHeading,
		text: colors.text,
		muted: colors.muted,
		dim: colors.dim,
		rail: colors.borderMuted,
		success: colors.success,
		warning: colors.warning,
		error: colors.error,
		added: colors.toolDiffAdded,
		removed: colors.toolDiffRemoved,
		hash: colors.syntaxFunction,
	};
	palettes.set(colors, palette);
	return palette;
}

/**
 * A theme whose two tokens are the terminal's own default colors ("" in a theme), which Pi resolves to the colors the
 * terminal reports. The `system` theme has no token for them, and the mockup's panels are a shade of the background.
 * The other tokens are the ones Pi's fallbacks need to build a theme.
 */
let defaults: Theme | undefined;

/** The terminal's background and text colors, as the terminal reports them (Pi guesses them when it does not). */
export function terminalColors(theme: Theme): { background: Color; foreground: Color } {
	defaults ??= new Theme(
		{ text: "", muted: "", thinkingXhigh: "" } as ConstructorParameters<typeof Theme>[0],
		{ userMessageBg: "", selectedBg: "" } as ConstructorParameters<typeof Theme>[1],
		theme.getColorMode(),
	);
	const { userMessageBg, text } = defaults.colors;
	return { background: userMessageBg, foreground: text };
}

/** How far a panel moves from the background toward the text: a shade, not a block. */
const PANEL_SHADE = 0.06;

/** The color of a quiet panel: the background, a shade toward the text. */
export function panelColor(theme: Theme): Color {
	const { background, foreground } = terminalColors(theme);
	return mixColors(background, foreground, PANEL_SHADE);
}

export type Paint = (text: string, fg: Color, bold?: boolean) => string;

export function painter(theme: Theme): Paint {
	return (text, fg, bold = false) => theme.style(text, { fg, bold });
}

/** The thin bar between two groups of a line. */
export function divider(theme: Theme): string {
	return theme.style(` ${GLYPHS.vertical} `, { fg: paletteOf(theme).rail });
}

/** Green to amber to red as `share` (0 to 1) grows. */
export function heat(palette: Palette, share: number): Color {
	const clamped = Math.min(1, Math.max(0, share));
	return clamped < 0.6
		? mixColors(palette.success, palette.warning, clamped / 0.6)
		: mixColors(palette.warning, palette.error, (clamped - 0.6) / 0.4);
}

/** A bar of `cells` heavy-line cells, half-cell resolution, each filled cell coloured by its position on the heat scale. */
export function heatBar(paint: Paint, palette: Palette, share: number, cells: number): string {
	const halves = Math.round(Math.min(1, Math.max(0, share)) * cells * 2);
	let bar = "";
	for (let cell = 0; cell < cells; cell++) {
		const filled = halves - cell * 2;
		const color = heat(palette, (cell + 0.5) / cells);
		if (filled >= 2) bar += paint(GLYPHS.barFull, color);
		else if (filled === 1) bar += paint(GLYPHS.barHalf, color);
		else bar += paint(GLYPHS.barEmpty, palette.rail);
	}
	return bar;
}

export function sparkline(paint: Paint, palette: Palette, values: number[]): string {
	const max = Math.max(...values);
	return values
		.map((value) => {
			const share = max > 0 ? value / max : 0;
			const level = Math.min(GLYPHS.spark.length - 1, Math.round(share * (GLYPHS.spark.length - 1)));
			return paint(GLYPHS.spark[level], mixColors(palette.muted, palette.accent, share));
		})
		.join("");
}

export function formatTokens(count: number): string {
	if (count < 1000) return `${count}`;
	if (count < 10_000) return `${(count / 1000).toFixed(1)}k`;
	if (count < 1_000_000) return `${Math.round(count / 1000)}k`;
	if (count < 10_000_000) return `${(count / 1_000_000).toFixed(1)}M`;
	return `${Math.round(count / 1_000_000)}M`;
}

// ── frames ──────────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * A frame's top edge, `width` columns: `╭─ title ───╮`. The title is cut to fit; an empty title leaves a plain edge.
 */
export function frameTop(title: string, width: number, border: (text: string) => string): string {
	const room = width - 6;
	const shown = title && room > 0 ? ` ${truncateToWidth(title, room, GLYPHS.ellipsis)} ` : "";
	const head = border(GLYPHS.topLeft + GLYPHS.horizontal) + shown;
	return head + border(GLYPHS.horizontal.repeat(Math.max(0, width - visibleWidth(head) - 1)) + GLYPHS.topRight);
}

/**
 * A frame's bottom edge, `width` columns: `╰─ left ───── right ─╯`. The right text goes first when space runs out,
 * then the left one.
 */
export function frameBottom(left: string, right: string, width: number, border: (text: string) => string): string {
	const inner = width - 4;
	let rightShown = right && visibleWidth(right) + 2 <= inner ? ` ${right} ` : "";
	let leftShown = left ? ` ${left} ` : "";
	if (visibleWidth(leftShown) + visibleWidth(rightShown) > inner) rightShown = "";
	if (visibleWidth(leftShown) > inner) leftShown = truncateToWidth(leftShown, inner, GLYPHS.ellipsis);
	const fill = Math.max(0, inner - visibleWidth(leftShown) - visibleWidth(rightShown));
	return (
		border(GLYPHS.bottomLeft + GLYPHS.horizontal) +
		leftShown +
		border(GLYPHS.horizontal.repeat(fill)) +
		rightShown +
		border(GLYPHS.horizontal + GLYPHS.bottomRight)
	);
}

/** One line inside a frame: its border, `content` cut or padded to `inner` columns, its border. */
export function framed(content: string, inner: number, border: (text: string) => string): string {
	const fitted = truncateToWidth(content, inner, GLYPHS.ellipsis);
	return `${border(GLYPHS.vertical)} ${fitted}${" ".repeat(Math.max(0, inner - visibleWidth(fitted)))} ${border(GLYPHS.vertical)}`;
}

/** A dotted rule across a frame's inside, setting apart what is not one of the choices above it. */
export function rule(theme: Theme, inner: number): string {
	return theme.style("╌".repeat(Math.max(0, inner)), { fg: paletteOf(theme).rail });
}
