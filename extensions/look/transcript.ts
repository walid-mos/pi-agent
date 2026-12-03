/**
 * The order of the transcript as Pi draws it, reduced to what decides a run of tool calls: tool calls, and breaks
 * (anything Pi draws between two calls: user text, assistant text, a visible thinking label, an error line, a summary).
 */

export type Item = { kind: "call"; id: string } | { kind: "break" };

const BREAK: Item = { kind: "break" };

type Block = { type: string; text?: string; thinking?: string; id?: string };
type Message = { role: string; content?: unknown; stopReason?: string };
type Entry = { type: string; message?: Message };

/**
 * What one message adds to the transcript. A tool result adds nothing: Pi draws it inside its call. Thinking breaks a
 * run only when Pi shows it (`thinkingShown`); hidden thinking draws nothing once its label is empty.
 */
export function messageItems(message: Message, thinkingShown: boolean): Item[] {
	if (message.role === "toolResult") return [];
	if (message.role !== "assistant") return [BREAK];
	const items: Item[] = [];
	for (const block of Array.isArray(message.content) ? (message.content as Block[]) : []) {
		if (block.type === "toolCall" && block.id) items.push({ kind: "call", id: block.id });
		else if (block.type === "text" && block.text?.trim()) items.push(BREAK);
		else if (block.type === "thinking" && thinkingShown && block.thinking?.trim()) items.push(BREAK);
	}
	// Pi draws these stops as an error line after the message.
	if (message.stopReason === "error" || message.stopReason === "aborted" || message.stopReason === "length") items.push(BREAK);
	return items;
}

/** What one session entry adds: messages, and the summaries and custom messages Pi draws as their own blocks. */
export function entryItems(entry: Entry, thinkingShown: boolean): Item[] {
	if (entry.type === "message" && entry.message) return messageItems(entry.message, thinkingShown);
	if (entry.type === "compaction" || entry.type === "branch_summary" || entry.type === "custom_message") return [BREAK];
	return [];
}

/** The run of each call, by call id: the calls around it, in order, with no break between them. */
export function runsOf(items: readonly Item[]): Map<string, string[]> {
	const runs = new Map<string, string[]>();
	let run: string[] = [];
	for (const item of items) {
		if (item.kind === "break") {
			run = [];
			continue;
		}
		run.push(item.id);
		if (!runs.has(item.id)) runs.set(item.id, run);
	}
	return runs;
}
