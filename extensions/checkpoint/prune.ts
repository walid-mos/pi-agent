/**
 * Pruning: old long tool results are replaced in the model's context by a one-line stub, by code, with no model call.
 *
 * Tool results are most of an agent's context (56 % in CliffCompaction, 2609.26779), and masking old ones matches a
 * model summary at a fraction of the cost (The Complexity Trap, 2508.21433). Each stub is a `context_edit` entry:
 * the original stays in the session, Pi renders the same bytes on every later request, and history_read reads the
 * original back. The assistant's tool call is not touched, so the model still sees what it asked for.
 *
 * Every edit breaks the prompt cache from the edited point on, so stubs are written in batches (CADOC, 2609.37012).
 */

import type { ContextEditEntryDraft, SessionProjection } from "@earendil-works/pi-coding-agent";
import { estimateTokens } from "@earendil-works/pi-coding-agent";

import { PRUNE_MIN_CHARS } from "./checkpoint.ts";
import { CHARS_PER_TOKEN, clip, contentText } from "./entries.ts";

const STUB_MARK = "[pruned ";
/** Errors are worth more than other output: one is stubbed only when it is very long. */
const PRUNE_MIN_ERROR_CHARS = 4_000;
const PROTECTED_BASENAMES = new Set(["SKILL.md", "AGENTS.md", "CLAUDE.md", "DESIGN.md", "manifest.md"]);

export type PruneBatch = { drafts: ContextEditEntryDraft[]; savedTokens: number; prunedPaths: string[] };

/**
 * Instruction, design-system, template, and acceptance-manifest files whose latest read stays verbatim in context so
 * pruning never strips active rules mid-task.
 */
export function isProtectedReadPath(filePath: string): boolean {
	const normalized = filePath.replace(/\\/g, "/").replace(/^@/, "");
	const base = normalized.slice(normalized.lastIndexOf("/") + 1);
	if (PROTECTED_BASENAMES.has(base)) return true;
	if (normalized.includes("/references/") && normalized.endsWith(".md")) return true;
	if (normalized.includes("/templates/") && normalized.endsWith(".html")) return true;
	return false;
}

type ToolCallMeta = { name: string; path?: string; sliceKey?: string };

function readToolCalls(projection: SessionProjection): Map<string, ToolCallMeta> {
	const calls = new Map<string, ToolCallMeta>();
	for (const { messages } of projection.entries) {
		for (const message of messages) {
			const record = message as unknown as { role: string; content?: unknown };
			if (record.role !== "assistant" || !Array.isArray(record.content)) continue;
			for (const block of record.content as { type?: string; id?: string; name?: string; arguments?: Record<string, unknown> }[]) {
				if (block.type !== "toolCall" || !block.id || !block.name) continue;
				const path = typeof block.arguments?.path === "string" ? block.arguments.path : undefined;
				const offset = typeof block.arguments?.offset === "number" ? block.arguments.offset : 0;
				const limit = typeof block.arguments?.limit === "number" ? block.arguments.limit : "";
				const normalized = path ? path.replace(/\\/g, "/").replace(/^@/, "") : undefined;
				calls.set(block.id, {
					name: block.name,
					path: normalized,
					sliceKey: normalized ? `${normalized}#${offset}:${limit}` : undefined,
				});
			}
		}
	}
	return calls;
}

/** Index of the first projected entry inside the recent context that pruning never touches. */
function tailIndex(projection: SessionProjection, tailTokens: number): number {
	let tokens = 0;
	let index = projection.entries.length;
	while (index > 0 && tokens < tailTokens) {
		index--;
		for (const message of projection.entries[index].messages) tokens += estimateTokens(message);
	}
	return index;
}

/** Stubs the long tool results from the projected entry `from` up to the recent context of `tailTokens`. */
export function pruneBatch(projection: SessionProjection, tailTokens: number, from = 0): PruneBatch {
	const drafts: ContextEditEntryDraft[] = [];
	const prunedPaths = new Set<string>();
	let savedChars = 0;
	const calls = readToolCalls(projection);

	// Keep the latest non-error read of every protected instruction/template/manifest slice intact across pruning.
	const latestProtectedIndex = new Map<string, number>();
	for (let index = 0; index < projection.entries.length; index++) {
		const { sourceEntry, messages } = projection.entries[index];
		if (sourceEntry.type !== "message" || messages.length !== 1) continue;
		const message = messages[0] as unknown as { role: string; toolCallId?: string; toolName?: string; isError?: boolean; content: unknown };
		if (message.role !== "toolResult" || message.isError || message.toolName !== "read") continue;
		if (contentText(message.content).startsWith(STUB_MARK)) continue;
		const meta = message.toolCallId ? calls.get(message.toolCallId) : undefined;
		if (meta?.path && meta.sliceKey && isProtectedReadPath(meta.path)) {
			latestProtectedIndex.set(meta.sliceKey, index);
		}
	}

	const end = tailIndex(projection, tailTokens);
	for (let index = from; index < end; index++) {
		const { sourceEntry, messages } = projection.entries[index];
		if (sourceEntry.type !== "message" || messages.length !== 1) continue;
		const message = messages[0] as unknown as { role: string; toolCallId?: string; toolName?: string; isError?: boolean; content: unknown };
		if (message.role !== "toolResult") continue;
		const meta = message.toolCallId ? calls.get(message.toolCallId) : undefined;
		if (meta?.sliceKey && latestProtectedIndex.get(meta.sliceKey) === index) continue;
		const text = contentText(message.content);
		if (text.startsWith(STUB_MARK)) continue;
		const hasImage = Array.isArray(message.content) && message.content.some((block: { type: string }) => block.type === "image");
		const min = message.isError ? PRUNE_MIN_ERROR_CHARS : PRUNE_MIN_CHARS;
		if (text.length <= min && !hasImage) continue;
		const firstLine = text.split("\n").find((line) => line.trim()) ?? "";
		const stub = `${STUB_MARK}${message.toolName ?? "tool"} result: ${text.length} chars${message.isError ? ", error" : ""}${hasImage ? ", with images" : ""}. First line: ${clip(firstLine, 160)} · history_read entry=${sourceEntry.id}]`;
		drafts.push({ type: "context_edit", targetId: sourceEntry.id, replacement: { content: [{ type: "text", text: stub }] } });
		if (meta?.path) prunedPaths.add(meta.path);
		savedChars += text.length - stub.length;
	}
	return { drafts, savedTokens: Math.max(0, Math.round(savedChars / CHARS_PER_TOKEN)), prunedPaths: [...prunedPaths] };
}
