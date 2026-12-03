/**
 * Drawing of a run of tool calls as one frame: a rounded border titled with the run's summary, one line per call
 * (status mark, tool, target, and at the right what it produced), and under a call its body: the cause of a failure
 * when collapsed, the full output when expanded (`ctrl+o`).
 *
 * Glyphs and frame pieces come from `style.ts`.
 */

import { renderDiff, type Theme } from "@earendil-works/pi-coding-agent";
import { type Component, truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";
import { homedir } from "node:os";
import { relative } from "node:path";

import { frameBottom, frameTop, framed, GLYPHS } from "./style.ts";

/** What a renderer has seen of one call: its arguments, its state, its result and Pi's own drawing of its output. */
export type Call = {
	id: string;
	name: string;
	args: Record<string, unknown>;
	cwd: string;
	outputPad: number;
	executionStarted: boolean;
	partial: boolean;
	error: boolean;
	/** Whether the call's output is shown: Pi's state (`ctrl+o`), unless a click on the call chose otherwise. */
	expanded: boolean;
	/** Pi's own expanded state for the call, last seen. */
	piExpanded: boolean;
	/** The state a click chose, until Pi's own state changes (`ctrl+o`). */
	clicked: boolean | undefined;
	/** The tool renderer's output drawn again for another expanded state, once the call has a result. */
	redraw: ((expanded: boolean) => void) | undefined;
	durationMs: number | undefined;
	result: { content?: { type: string; text?: string }[]; details?: unknown } | undefined;
	/** The output component of the tool's own renderer (Pi's built-in one, or another extension's). */
	output: Component | undefined;
};

/** Tools that only look around: drawn dimmed, since what matters is what changes. */
const QUIET = new Set(["read", "grep", "find", "ls"]);
/** Pi's tools, which get a line of their own here. Any other tool gets a generic line and keeps its renderer's output. */
const BUILT_IN = new Set([...QUIET, "write", "edit", "bash"]);
/** Lines of another tool's collapsed output kept under its line: enough for an answer, not for a dump. */
const COLLAPSED_FOREIGN_LINES = 3;
/** Lines of a written file shown when expanded. */
const WRITE_PREVIEW_LINES = 30;
/** Width of the tool name column, the longest built-in name. */
const NAME_WIDTH = 5;

type Status = "pending" | "running" | "ok" | "error";

function statusOf(call: Call): Status {
	if (call.error) return "error";
	if (call.result && !call.partial) return "ok";
	return call.executionStarted ? "running" : "pending";
}

function text(call: Call): string {
	return (call.result?.content ?? []).flatMap((part) => (part.type === "text" && part.text ? [part.text] : [])).join("\n");
}

function lines(value: string): string[] {
	return value.split("\n").filter((line) => line.trim());
}

function str(value: unknown): string {
	return typeof value === "string" ? value : "";
}

function shortPath(path: string, cwd: string): string {
	if (!path) return "";
	const inside = relative(cwd, path);
	if (path.startsWith("/") && !inside.startsWith("..")) return inside || ".";
	const home = homedir();
	return path.startsWith(home) ? `~${path.slice(home.length)}` : path;
}

function formatDuration(ms: number): string {
	return ms < 1000 ? `${Math.round(ms)}ms` : `${(ms / 1000).toFixed(1)}s`;
}

/** Pi's diff of an edit call, once it has one. */
function editDiff(call: Call): string | undefined {
	const diff = (call.result?.details as { diff?: unknown } | undefined)?.diff;
	return call.name === "edit" && typeof diff === "string" ? diff : undefined;
}

/** Lines added and removed by a call, from Pi's diff of an edit or the content of a write. */
function changes(call: Call): { added: number; removed: number } {
	if (call.name === "write" && !call.error) return { added: str(call.args.content).split("\n").length, removed: 0 };
	const diff = editDiff(call);
	if (diff === undefined) return { added: 0, removed: 0 };
	let added = 0;
	let removed = 0;
	for (const line of diff.split("\n")) {
		if (line.startsWith("+")) added++;
		else if (line.startsWith("-")) removed++;
	}
	return { added, removed };
}

function changeText(theme: Theme, added: number, removed: number): string {
	const parts = [];
	if (added) parts.push(theme.fg("success", `+${added}`));
	if (removed) parts.push(theme.fg("error", `−${removed}`));
	return parts.join(" ");
}

/** The exit code Pi's bash tool appends to a failed command's output. */
function exitCode(call: Call): string | undefined {
	return /Command exited with code (\d+)/.exec(text(call))?.[1];
}

/** The line that says why a call failed: the last line of its output that is not Pi's exit status. */
function cause(call: Call): string {
	const kept = lines(text(call)).filter((line) => !/^Command exited with code \d+$/.test(line.trim()));
	return kept.at(-1)?.trim() ?? "failed";
}

/** An MCP tool's name as Pi gives it, `mcp__<server>__<tool>`. */
const MCP = /^mcp__(.+?)__(.+)$/;

/** The name drawn for a call: Pi's tools by their own name, the questionnaire as `ask`, an MCP tool by its server. */
function shownName(call: Call): string {
	if (call.name === "ask_user_question") return "ask";
	return MCP.exec(call.name)?.[1] ?? call.name;
}

function firstString(args: Record<string, unknown>): string {
	return Object.values(args).find((value): value is string => typeof value === "string")?.split("\n")[0] ?? "";
}

function target(call: Call): string {
	const { args, cwd } = call;
	const mcp = MCP.exec(call.name);
	if (mcp) return [mcp[2], firstString(args)].filter(Boolean).join("  ");
	switch (call.name) {
		case "read": {
			const path = shortPath(str(args.path), cwd);
			return typeof args.offset === "number" ? `${path}:${args.offset}` : path;
		}
		case "write":
		case "edit":
			return shortPath(str(args.path), cwd);
		case "ls":
			return shortPath(str(args.path), cwd) || ".";
		case "bash":
			return str(args.command).split("\n")[0];
		case "grep": {
			const where = shortPath(str(args.path), cwd);
			return where ? `${str(args.pattern)}  ${where}` : str(args.pattern);
		}
		case "find":
			return str(args.pattern);
		case "ask_user_question": {
			const count = Array.isArray(args.questions) ? args.questions.length : 0;
			return count === 1 ? "1 question" : `${count} questions`;
		}
		default:
			return firstString(args);
	}
}

/** What a call produced, drawn at the right of its line. */
function meta(call: Call, theme: Theme): string {
	const status = statusOf(call);
	const time = call.durationMs !== undefined ? formatDuration(call.durationMs) : "";
	if (status === "pending" || status === "running") return "";
	if (status === "error") {
		const code = exitCode(call);
		return [code ? theme.fg("error", `exit ${code}`) : theme.fg("error", "failed"), time && theme.fg("muted", time)]
			.filter(Boolean)
			.join(theme.fg("dim", ` ${GLYPHS.separator} `));
	}
	const count = lines(text(call)).length;
	switch (call.name) {
		case "read":
			return theme.fg("muted", `${count} lines`);
		case "grep":
			return theme.fg("muted", `${count} matches`);
		case "find":
			return theme.fg("muted", `${count} files`);
		case "ls":
			return theme.fg("muted", `${count} entries`);
		case "write":
		case "edit": {
			const { added, removed } = changes(call);
			return changeText(theme, added, removed);
		}
		case "ask_user_question": {
			const details = call.result?.details as { cancelled?: boolean; chat?: unknown } | undefined;
			if (details?.cancelled) return theme.fg("warning", "cancelled");
			return details?.chat ? theme.fg("warning", "paused") : theme.fg("muted", "answered");
		}
		default:
			return theme.fg("muted", time);
	}
}

function mark(status: Status, theme: Theme): string {
	if (status === "ok") return theme.fg("success", GLYPHS.ok);
	if (status === "error") return theme.fg("error", GLYPHS.error);
	return theme.fg(status === "running" ? "accent" : "dim", GLYPHS.running);
}

/** The output's lines without the blank lines its renderer puts around it. */
function outputLines(call: Call, width: number): string[] {
	const rendered = call.output ? [...call.output.render(width)] : [];
	while (rendered.length && !rendered[0].trim()) rendered.shift();
	while (rendered.length && !rendered.at(-1)?.trim()) rendered.pop();
	return rendered;
}

/** What is drawn under a call's line, at `width` columns. */
function body(call: Call, theme: Theme, width: number): string[] {
	const builtIn = BUILT_IN.has(call.name);
	if (!call.expanded) {
		if (statusOf(call) === "error") return [theme.fg("error", cause(call))];
		return builtIn ? [] : outputLines(call, width).slice(0, COLLAPSED_FOREIGN_LINES);
	}
	const diff = call.error ? undefined : editDiff(call);
	if (diff !== undefined) return renderDiff(diff).split("\n");
	if (call.name === "write" && !call.error) {
		const content = str(call.args.content).split("\n");
		const shown = content.slice(0, WRITE_PREVIEW_LINES).map((line) => theme.fg("toolOutput", line));
		const more = content.length - shown.length;
		return more > 0 ? [...shown, theme.fg("dim", `${GLYPHS.ellipsis} ${more} more lines`)] : shown;
	}
	return outputLines(call, width);
}

/** The title of a run's frame: how many calls, what they changed, what failed, how long it took. */
function legend(calls: readonly Call[], theme: Theme): string {
	const sep = theme.fg("dim", ` ${GLYPHS.separator} `);
	const parts = [theme.fg("muted", calls.length === 1 ? "1 step" : `${calls.length} steps`)];
	let added = 0;
	let removed = 0;
	for (const call of calls) {
		const change = changes(call);
		added += change.added;
		removed += change.removed;
	}
	if (added || removed) parts.push(changeText(theme, added, removed));
	const failed = calls.filter((call) => call.error).length;
	if (failed) parts.push(theme.fg("error", `${failed} failed`));
	if (calls.some((call) => statusOf(call) === "running" || statusOf(call) === "pending")) {
		parts.push(theme.fg("accent", "running"));
	} else {
		const total = calls.reduce((sum, call) => sum + (call.durationMs ?? 0), 0);
		if (total) parts.push(theme.fg("muted", formatDuration(total)));
	}
	return parts.join(sep);
}

/** The line of one call: mark, name and target at the left, what it produced at the right. */
function callLine(call: Call, theme: Theme, inner: number): string {
	const quiet = QUIET.has(call.name) && !call.error;
	const name = shownName(call).padEnd(NAME_WIDTH);
	const head = `${mark(statusOf(call), theme)} ${quiet ? theme.fg("muted", name) : theme.fg("toolTitle", theme.bold(name))} `;
	const right = meta(call, theme);
	const room = inner - visibleWidth(head) - (right ? visibleWidth(right) + 2 : 0);
	const shown = truncateToWidth(target(call).replace(/\s+/g, " "), Math.max(0, room), GLYPHS.ellipsis);
	const left = head + (quiet ? theme.fg("muted", shown) : theme.fg("text", shown));
	return right ? left + " ".repeat(Math.max(1, inner - visibleWidth(left) - visibleWidth(right))) + right : left;
}

/** Indent of a call's body under its line, past the mark. */
const BODY_INDENT = 2;

/** A drawn run: its lines, and for each line the call it belongs to (none for the frame's edges). */
export type DrawnRun = { lines: string[]; owners: (Call | undefined)[] };

/** The whole frame of a run of calls, `width` columns wide with Pi's output padding on both sides. */
export function drawRun(calls: readonly Call[], theme: Theme, width: number): DrawnRun {
	const pad = calls[0]?.outputPad ?? 1;
	const outer = width - 2 * pad;
	const inner = outer - 4;
	if (inner < 10) return { lines: calls.map((call) => truncateToWidth(callLine(call, theme, width), width)), owners: [...calls] };
	const margin = " ".repeat(pad);
	const border = (text: string) => theme.fg("borderMuted", text);
	const lines = [margin + frameTop(legend(calls, theme), outer, border)];
	const owners: (Call | undefined)[] = [undefined];
	const indent = " ".repeat(BODY_INDENT);
	for (const call of calls) {
		lines.push(margin + framed(callLine(call, theme, inner), inner, border));
		owners.push(call);
		for (const line of body(call, theme, inner - BODY_INDENT)) {
			lines.push(margin + framed(indent + line, inner, border));
			owners.push(call);
		}
	}
	lines.push(margin + frameBottom("", "", outer, border));
	owners.push(undefined);
	return { lines, owners };
}
