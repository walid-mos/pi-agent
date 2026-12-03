/**
 * How results of the e2e and chrome MCP servers look in Pi's transcript, as a pure function of the result: a collapsed
 * result is one `muted` line; an expanded one is the text in `toolOutput`; a failure is its text in `error`. Results
 * come from outside servers, so any shape is accepted, and their text is drawn without its escape sequences and
 * control characters.
 */

import { stripVTControlCharacters } from "node:util";

export type Role = "muted" | "toolOutput" | "error";

export type Theme = { fg(role: Role, text: string): string };

export type Result = { content?: { type: string; text?: string }[] } | undefined;

/** Lines of a result's text shown when it is expanded. */
const EXPANDED_LINES = 20;

/**
 * chrome's lists, by the heading that opens one, whatever tool returns it and whatever lines come before it (chrome's
 * notes and emulation state, Pi's warning that it cut the text): the line that starts each item, and what an item is
 * called.
 */
const LISTS = new Map([
	["## Console messages", { item: /^msgid=/, name: "console message" }],
	["## Network requests", { item: /^reqid=/, name: "network request" }],
	["## Pages", { item: /^\d+: /, name: "page" }],
]);

export function formatResult(result: Result, expanded: boolean, isError: boolean, theme: Theme): string {
	const content = Array.isArray(result?.content) ? result.content : [];
	if (content.length === 0) return "";
	const text = printable(
		content
			.filter((c) => c.type === "text" && typeof c.text === "string")
			.map((c) => c.text)
			.join("\n"),
	);
	if (isError) return theme.fg("error", expanded ? text : firstLine(text));
	const images = content.filter((c) => c.type === "image").length;
	const imageNote = images > 0 ? counted(images, "image") : undefined;
	const lines = text.split("\n");
	if (expanded) {
		const shown = imageNote ? [theme.fg("muted", imageNote)] : [];
		if (text) shown.push(theme.fg("toolOutput", lines.slice(0, EXPANDED_LINES).join("\n")));
		if (lines.length > EXPANDED_LINES) shown.push(theme.fg("muted", `… ${lines.length - EXPANDED_LINES} more lines`));
		return shown.join("\n");
	}
	const list = lines.map((line) => LISTS.get(line)).find((found) => found !== undefined);
	const line = list ? counted(itemCount(text, list.item), list.name) : firstLine(text);
	return theme.fg("muted", [imageNote, line].filter(Boolean).join(" · "));
}

/** Text from outside as a terminal can draw it: no escape sequence, and no control character but the tab and the newline. */
function printable(text: string): string {
	return stripVTControlCharacters(text).replace(/[^\P{Cc}\t\n]/gu, "");
}

/** A paginated list states its total ("Showing 1-20 of 57"); a list on one page is counted. */
function itemCount(text: string, item: RegExp): number {
	const total = /^Showing \d+-\d+ of (\d+)/m.exec(text);
	return total ? Number(total[1]) : text.split("\n").filter((line) => item.test(line)).length;
}

function counted(count: number, noun: string): string {
	return `${count} ${noun}${count === 1 ? "" : "s"}`;
}

/** The first line that is neither empty nor a Markdown heading, or the first line when every line is one of those. */
function firstLine(text: string): string {
	const lines = text.split("\n");
	return lines.find((line) => line.trim() !== "" && !/^#+ /.test(line)) ?? lines[0];
}
