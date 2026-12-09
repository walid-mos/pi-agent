/**
 * Two-line above-editor progress widget rendered strictly with Pi's active theme roles (dark & light safe).
 */

import type { Theme } from "@earendil-works/pi-coding-agent";
import { truncateToWidth } from "@earendil-works/pi-tui";
import { type GoalState, nextOpenItem } from "./state.ts";

const TRACK_WIDTH = 10;
const WIDE_THRESHOLD = 64;

function progressTrack(done: number, total: number, theme: Theme): string {
	const filled = total > 0 ? Math.round((done / total) * TRACK_WIDTH) : 0;
	const empty = Math.max(0, TRACK_WIDTH - filled);
	const fillRole = done === total && total > 0 ? "success" : "accent";
	return `${theme.fg(fillRole, "━".repeat(filled))}${theme.fg("dim", "─".repeat(empty))}`;
}

export function renderGoalWidgetLines(state: GoalState, width: number, theme: Theme): string[] {
	const total = state.items.length;
	const done = state.items.filter((item) => item.done).length;
	const next = nextOpenItem(state);
	const track = progressTrack(done, total, theme);
	const count = theme.fg(done === total && total > 0 ? "success" : "text", `${done}/${total}`);
	const pausedNote = state.paused?.length ? theme.fg("muted", ` · ${state.paused.length} paused`) : "";

	let detail: string;
	if (state.status.kind === "blocked") {
		detail = `${theme.fg("error", "blocked")} ${theme.fg("text", state.status.reason)}`;
	} else if (state.status.kind === "waiting") {
		detail = `${theme.fg("warning", "waiting")} ${theme.fg("text", state.status.reason)}`;
	} else if (next) {
		const prefix = next.kind === "request" ? "final" : `#${next.id}`;
		detail = `${theme.fg("muted", prefix)} ${theme.fg("text", next.text)}`;
	} else {
		detail = theme.fg("success", "all items verified");
	}

	if (width < WIDE_THRESHOLD) {
		return [truncateToWidth(` ${theme.fg("muted", "goal")} ${count} ${detail}`, width)];
	}

	return [
		truncateToWidth(` ${theme.fg("muted", "goal")} ${track} ${count}${pausedNote}`, width),
		truncateToWidth(`      ${detail}`, width),
	];
}
