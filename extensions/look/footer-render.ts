/**
 * Drawing of the footer, the working loader and the input box's context gauge, from a plain snapshot of what they
 * show. Glyphs, colors and meters come from `style.ts`.
 *
 * Two lines, each with what it is about at the left and the right, groups split by a thin bar:
 *   1. the project, its branch and its changes | the speed, the routed model and the thinking level;
 *   2. the session and the last commit | what the session costs: tokens, cost, cache hits, quotas.
 * The context gauge sits in the input box's bottom border, where it is read while typing.
 */

import type { ContextUsage, Theme } from "@earendil-works/pi-coding-agent";
import { mixColors, truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";

import type { Repo } from "./git.ts";
import type { Quota, Route } from "./magpie.ts";
import { divider, formatTokens, GLYPHS, heat, heatBar, type Paint, type Palette, painter, paletteOf, sparkline } from "./style.ts";

/** Upstream providers Magpie routes to, by the `x-magpie-provider` name, and their mark. */
const PROVIDER_MARKS: Record<string, string> = { claude: "✻", codex: "◎", inco: "◇" };

export type GitView =
	| { kind: "loading" }
	| { kind: "ready"; repo: Repo }
	| { kind: "failed"; message: string };

export type Totals = { input: number; output: number; cacheRead: number; cacheWrite: number; cost: number };

/** What one frame of the footer shows. */
export type FooterModel = {
	now: number;
	/** Animation frame counter; it advances only while Pi works. */
	frame: number;
	busy: boolean;
	cwd: string;
	home: string;
	git: GitView;
	sessionName: string | undefined;
	/** The model selected in Pi: a Magpie routing group or any other model. */
	model: { provider: string; id: string } | undefined;
	/** The model Magpie routed the latest request of that group to. */
	route: Route | undefined;
	/** Thinking level, for a reasoning model. */
	thinking: ThinkingLevel | undefined;
	speed: {
		/** Estimate for the response streaming now. */
		live: number | undefined;
		/** Exact rates of the latest responses, oldest first. */
		history: number[];
		/** Wait before the first token of the latest response. */
		ttft: number | undefined;
		/** When the request in flight was sent and no token came yet. */
		waitingSince: number | undefined;
	};
	context: ContextUsage | undefined;
	totals: Totals;
	/** Share of the latest prompt read from the cache, 0 to 1. */
	cacheHit: number | undefined;
	quotas: Quota[];
	statuses: string[];
};

const THINKING_TOKENS = {
	off: "thinkingOff",
	minimal: "thinkingMinimal",
	low: "thinkingLow",
	medium: "thinkingMedium",
	high: "thinkingHigh",
	xhigh: "thinkingXhigh",
	max: "thinkingMax",
} as const;

export type ThinkingLevel = keyof typeof THINKING_TOKENS;

function formatAge(ms: number): string {
	const seconds = Math.max(0, Math.round(ms / 1000));
	if (seconds < 60) return `${seconds}s`;
	const minutes = Math.round(seconds / 60);
	if (minutes < 60) return `${minutes}m`;
	const hours = Math.round(minutes / 60);
	if (hours < 48) return `${hours}h`;
	const days = Math.round(hours / 24);
	if (days < 60) return `${days}d`;
	return `${Math.round(days / 30)}mo`;
}

function formatSeconds(ms: number): string {
	return ms < 10_000 ? `${(ms / 1000).toFixed(1)}s` : `${Math.round(ms / 1000)}s`;
}

function shorten(text: string, max: number): string {
	return visibleWidth(text) <= max ? text : `${truncateToWidth(text, Math.max(1, max - 1), "")}…`;
}

/** Text with a band of light sweeping across it, one cell at a time, while Pi works. */
function glinting(theme: Theme, palette: Palette, text: string, frame: number): string {
	const chars = [...text];
	const span = chars.length + 12;
	const position = (frame % span) - 6;
	return chars
		.map((char, index) => {
			const strength = Math.max(0, 1 - Math.abs(index - position) / 5) ** 1.5;
			return theme.style(char, { fg: mixColors(palette.text, palette.accent, strength), bold: true });
		})
		.join("");
}

/** Joins the non-empty groups of a line with the thin bar. */
function groups(theme: Theme, parts: string[]): string {
	return parts.filter(Boolean).join(divider(theme));
}

/** A line with `left` at the left and `right` at the right, if they fit `width` with a gap of one. */
function spread(left: string, right: string, width: number): string | undefined {
	const gap = width - visibleWidth(left) - visibleWidth(right);
	return gap >= 1 ? left + " ".repeat(gap) + right : undefined;
}

// ── line 1: project, branch, changes | speed, model, thinking ──────────────────────────────────────────────────

/** Ordered simplifications for a narrow terminal; each level keeps those before it. */
const TOP_LEVELS = [
	"full",
	"no-sparkline",
	"branch-24",
	"no-diff",
	"short-group",
	"no-thinking-label",
	"no-speed",
	"branch-16",
	"no-group",
	"no-thinking",
	"branch-10",
	"no-project",
] as const;
type TopLevel = (typeof TOP_LEVELS)[number];

function atLeast(level: TopLevel, step: TopLevel): boolean {
	return TOP_LEVELS.indexOf(level) >= TOP_LEVELS.indexOf(step);
}

function gitChips(paint: Paint, palette: Palette, repo: Extract<Repo, { kind: "repo" }>, withDiff: boolean): string {
	const { status, diff } = repo;
	const chips: string[] = [];
	if (status.conflicted) chips.push(paint(`${GLYPHS.conflicted}${status.conflicted}`, palette.error, true));
	if (status.staged) chips.push(paint(`${GLYPHS.staged}${status.staged}`, palette.success));
	if (status.modified) chips.push(paint(`${GLYPHS.modified}${status.modified}`, palette.warning));
	if (status.untracked) chips.push(paint(`${GLYPHS.untracked}${status.untracked}`, palette.muted));
	if (status.stash) chips.push(paint(`${GLYPHS.stash}${status.stash}`, palette.accent));
	if (chips.length === 0) chips.push(paint(GLYPHS.clean, palette.success));
	if (withDiff && (diff.insertions || diff.deletions)) {
		chips.push(`${paint(`+${diff.insertions}`, palette.added)} ${paint(`-${diff.deletions}`, palette.removed)}`);
	}
	return chips.join(" ");
}

function leftTop(model: FooterModel, theme: Theme, palette: Palette, level: TopLevel): string {
	const paint = painter(theme);
	// While Pi works the logo breathes, its accent brightening and dimming once every three seconds.
	const breath = model.busy ? (1 - Math.cos((model.frame / 30) * 2 * Math.PI)) / 2 : 0;
	const logo = paint(GLYPHS.pi, mixColors(palette.accent, palette.text, breath * 0.6), true);
	const git = model.git;
	if (git.kind === "ready" && git.repo.kind === "repo") {
		const repo = git.repo;
		const project = atLeast(level, "no-project") ? logo : `${logo} ${paint(repo.name, palette.text, true)}`;
		const { head, ahead, behind } = repo.status;
		const maxBranch = atLeast(level, "branch-10") ? 10 : atLeast(level, "branch-16") ? 16 : atLeast(level, "branch-24") ? 24 : 48;
		let branch =
			head.kind === "branch"
				? paint(`${GLYPHS.branch} ${shorten(head.name, maxBranch)}`, palette.accent)
				: head.kind === "detached"
					? paint(`${GLYPHS.commit} ${head.oid.slice(0, 7)}`, palette.warning)
					: paint(`${GLYPHS.branch} ${shorten(head.name, maxBranch)} (no commit)`, palette.accent);
		if (ahead) branch += paint(` ${GLYPHS.ahead}${ahead}`, palette.success);
		if (behind) branch += paint(` ${GLYPHS.behind}${behind}`, palette.warning);
		return groups(theme, [project, branch, gitChips(paint, palette, repo, !atLeast(level, "no-diff"))]);
	}
	const folder = model.cwd.split("/").filter(Boolean).at(-1) ?? "/";
	const state =
		git.kind === "loading" ? paint("…", palette.dim) : git.kind === "failed" ? paint(`${GLYPHS.warning} ${git.message}`, palette.error) : "";
	return groups(theme, [`${logo} ${paint(`${GLYPHS.folder} ${folder}`, palette.text, true)}`, state]);
}

function speed(model: FooterModel, theme: Theme, palette: Palette, level: TopLevel): string {
	const paint = painter(theme);
	const { live, history, waitingSince } = model.speed;
	if (model.busy) {
		const spinner = paint(GLYPHS.spinner[model.frame % GLYPHS.spinner.length], palette.accent, true);
		if (live !== undefined) return `${spinner} ${paint(`${Math.round(live)}`, palette.text, true)} ${paint("tok/s", palette.muted)}`;
		return waitingSince !== undefined ? `${spinner} ${paint(formatSeconds(model.now - waitingSince), palette.muted)}` : spinner;
	}
	const last = history.at(-1);
	if (last === undefined) return "";
	let content = `${paint(GLYPHS.bolt, palette.accent)} ${paint(`${Math.round(last)}`, palette.text, true)} ${paint("tok/s", palette.muted)}`;
	if (history.length > 1 && !atLeast(level, "no-sparkline")) content += ` ${sparkline(paint, palette, history)}`;
	return content;
}

/** Provider mark, routing group, routed model in bold, glinting while Pi works. */
function modelName(model: FooterModel, theme: Theme, palette: Palette, level: TopLevel): string {
	const paint = painter(theme);
	const selected = model.model;
	if (!selected) return paint("no model", palette.muted);
	const routed = model.route;
	const mark = routed?.provider ? PROVIDER_MARKS[routed.provider] : undefined;
	const lead = mark ? `${paint(mark, palette.accent2)} ` : "";
	// A routing group shows its name, then the model it routed to; any other model is shown alone.
	const group =
		routed && !atLeast(level, "no-group")
			? `${paint(atLeast(level, "short-group") ? selected.id.replace(/^group\//, "") : selected.id, palette.muted)} ${paint(GLYPHS.prompt, palette.dim)} `
			: "";
	const label = routed ? routed.model : selected.id;
	const name = label.slice(label.indexOf("/") + 1);
	return lead + group + (model.busy ? glinting(theme, palette, name, model.frame) : paint(name, palette.text, true));
}

function thinking(model: FooterModel, theme: Theme, level: TopLevel): string {
	if (!model.thinking || atLeast(level, "no-thinking")) return "";
	const color = theme.colors[THINKING_TOKENS[model.thinking]];
	const icon = theme.style(GLYPHS.thinking, { fg: color });
	return atLeast(level, "no-thinking-label") ? icon : `${icon} ${theme.style(model.thinking, { fg: paletteOf(theme).muted })}`;
}

function rightTop(model: FooterModel, theme: Theme, palette: Palette, level: TopLevel): string {
	return groups(theme, [
		atLeast(level, "no-speed") ? "" : speed(model, theme, palette, level),
		modelName(model, theme, palette, level),
		thinking(model, theme, level),
	]);
}

function topLine(model: FooterModel, theme: Theme, palette: Palette, width: number): string {
	let left = "";
	let right = "";
	for (const level of TOP_LEVELS) {
		left = leftTop(model, theme, palette, level);
		right = rightTop(model, theme, palette, level);
		const line = spread(left, right, width);
		if (line) return line;
	}
	// Narrower than every level: the model stays whole, the project side is cut.
	return truncateToWidth(left, Math.max(0, width - visibleWidth(right) - 1), "…") + " " + right;
}

// ── line 2: session, last commit | tokens, cost, cache, quotas ─────────────────────────────────────────────────

const BOTTOM_LEVELS = ["full", "no-ttft", "no-cache", "short-bar", "no-tokens", "no-age", "no-quota"] as const;
type BottomLevel = (typeof BOTTOM_LEVELS)[number];

function atLeastBottom(level: BottomLevel, step: BottomLevel): boolean {
	return BOTTOM_LEVELS.indexOf(level) >= BOTTOM_LEVELS.indexOf(step);
}

/** The fixed part of the left side, and the commit subject that fills what space is left. */
function leftBottom(model: FooterModel, theme: Theme, palette: Palette, level: BottomLevel): { fixed: string; subject: string } {
	const paint = painter(theme);
	const git = model.git;
	const repo = git.kind === "ready" && git.repo.kind === "repo" ? git.repo : undefined;
	const parts: string[] = [];
	if (model.sessionName) parts.push(`${paint(GLYPHS.session, palette.accent)} ${paint(model.sessionName, palette.text)}`);
	let subject = "";
	if (repo?.commit) {
		let commit = paint(repo.commit.hash, palette.hash);
		if (!atLeastBottom(level, "no-age")) commit += ` ${paint(formatAge(model.now - repo.commit.time), palette.dim)}`;
		parts.push(commit);
		subject = repo.commit.subject;
	}
	return { fixed: groups(theme, parts), subject };
}

function rightBottom(model: FooterModel, theme: Theme, palette: Palette, level: BottomLevel): string {
	const paint = painter(theme);
	const parts: string[] = [];
	const ttft = model.speed.ttft;
	if (ttft !== undefined && !atLeastBottom(level, "no-ttft")) {
		parts.push(`${paint(GLYPHS.clock, palette.dim)} ${paint(formatSeconds(ttft), palette.muted)}`);
	}
	const { totals } = model;
	if ((totals.input || totals.output || totals.cost) && !atLeastBottom(level, "no-tokens")) {
		const prompt = totals.input + totals.cacheRead + totals.cacheWrite;
		let tokens = `${paint("↑", palette.dim)}${paint(formatTokens(prompt), palette.muted)} ${paint("↓", palette.dim)}${paint(formatTokens(totals.output), palette.muted)}`;
		if (totals.cost > 0) tokens += ` ${paint(`$${totals.cost.toFixed(2)}`, palette.text)}`;
		parts.push(tokens);
	}
	if (model.cacheHit !== undefined && !atLeastBottom(level, "no-cache")) {
		parts.push(`${paint("cache", palette.dim)} ${paint(`${Math.round(model.cacheHit * 100)}%`, palette.muted)}`);
	}
	if (!atLeastBottom(level, "no-quota")) {
		for (const quota of model.quotas) {
			parts.push(
				`${paint(quota.window, palette.dim)} ${heatBar(paint, palette, quota.used, atLeastBottom(level, "short-bar") ? 4 : 6)} ${paint(`${Math.round(quota.used * 100)}%`, heat(palette, quota.used))}`,
			);
		}
	}
	return groups(theme, parts);
}

function bottomLine(model: FooterModel, theme: Theme, palette: Palette, width: number): string {
	const paint = painter(theme);
	for (const level of BOTTOM_LEVELS) {
		const { fixed, subject } = leftBottom(model, theme, palette, level);
		const right = rightBottom(model, theme, palette, level);
		const room = width - visibleWidth(fixed) - visibleWidth(right) - 2;
		if (room < 0) continue;
		const shown = subject && room >= 10 ? `${fixed ? " " : ""}${paint(truncateToWidth(subject, room - 1, "…"), palette.muted)}` : "";
		return fixed + shown + " ".repeat(Math.max(1, width - visibleWidth(fixed) - visibleWidth(shown) - visibleWidth(right))) + right;
	}
	// Narrower than every level: the costs stay whole, the commit side is cut.
	const { fixed } = leftBottom(model, theme, palette, "no-quota");
	const right = rightBottom(model, theme, palette, "no-quota");
	return truncateToWidth(fixed, Math.max(0, width - visibleWidth(right) - 1), "…") + " " + right;
}

// ── footer, loader and context gauge ───────────────────────────────────────────────────────────────────────────

/** Statuses that other extensions set with `ctx.ui.setStatus()`, flattened to one line each. */
function sanitize(text: string): string {
	return text.replace(/[\r\n\t]/g, " ").replace(/ +/g, " ").trim();
}

export function renderFooter(model: FooterModel, theme: Theme, width: number): string[] {
	const palette = paletteOf(theme);
	// One column of margin on each side, as the frames above have.
	const inner = Math.max(1, width - 2);
	const lines = [topLine(model, theme, palette, inner), bottomLine(model, theme, palette, inner)];
	if (model.statuses.length > 0) lines.push(truncateToWidth(model.statuses.map(sanitize).join(divider(theme)), inner, "…"));
	return lines.map((line) => ` ${truncateToWidth(line, inner, "")}`);
}

/** The context window's gauge: `ctx ━━╸──── 11% 110k/1.0M`, or nothing before the first response. */
export function contextGauge(context: ContextUsage | undefined, theme: Theme, cells: number): string {
	if (!context) return "";
	const palette = paletteOf(theme);
	const paint = painter(theme);
	const share = context.percent === null ? 0 : context.percent / 100;
	const percent = context.percent === null ? "?" : `${Math.round(context.percent)}%`;
	const size = `${context.tokens === null ? "?" : formatTokens(context.tokens)}/${formatTokens(context.contextWindow)}`;
	return `${paint("ctx", palette.dim)} ${heatBar(paint, palette, share, cells)} ${paint(percent, context.percent === null ? palette.dim : heat(palette, share), true)} ${paint(size, palette.dim)}`;
}

const COMET_CELLS = 8;
const COMET_TRAIL = [1, 0.55, 0.3, 0.12];

/**
 * Frames of the working loader: a comet sweeping back and forth along a rail, its tail fading into the rail's color.
 * Built from the theme of the moment, so rebuild them when a run starts.
 */
export function cometFrames(theme: Theme): string[] {
	const palette = paletteOf(theme);
	const positions = [...Array(COMET_CELLS).keys(), ...[...Array(COMET_CELLS - 2).keys()].map((index) => COMET_CELLS - 2 - index)];
	return positions.map((head, step) => {
		const forward = step < COMET_CELLS;
		let frame = "";
		for (let cell = 0; cell < COMET_CELLS; cell++) {
			const behind = forward ? head - cell : cell - head;
			const strength = behind >= 0 && behind < COMET_TRAIL.length ? COMET_TRAIL[behind] : 0;
			frame +=
				strength > 0
					? theme.style(GLYPHS.barFull, { fg: mixColors(palette.rail, palette.accent, strength), bold: behind === 0 })
					: theme.style(GLYPHS.barEmpty, { fg: palette.rail });
		}
		return frame;
	});
}
