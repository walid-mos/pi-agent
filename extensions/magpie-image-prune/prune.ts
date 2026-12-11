/**
 * Cache-safe historical image pruning for Magpie requests.
 *
 * Visual QA and screenshot loops accumulate dozens of base64 PNGs (10–30 MB per request) in conversation history,
 * bloating HTTP payloads, saturating gateway RAM, and triggering repeated full-context replays on upstream TUI
 * backends. Naive sliding-window pruning mutates the prefix on every turn and busts prompt caching; instead, this
 * pruner quantizes removal into fixed batches strictly before the current turn and the newest retained images.
 */

import type { ImageContent, Message, TextContent, TranscriptContext } from "@earendil-works/pi-ai";

/** Most recent historical image-bearing messages kept verbatim before the current turn for visual comparison. */
export const KEEP_RECENT_IMAGES = 2;

/** Number of older image-bearing messages pruned per batch so the wire prefix stays byte-identical between batches. */
export const PRUNE_BATCH_SIZE = 4;

/** Deterministic placeholder substituted for each pruned historical image block. */
export const PRUNED_IMAGE_PLACEHOLDER = "[historical image omitted to bound request size]";

function hasImageBlock(content: readonly (TextContent | ImageContent)[]): boolean {
	return content.some((block) => block.type === "image");
}

function replaceImageBlocks(content: readonly (TextContent | ImageContent)[]): (TextContent | ImageContent)[] {
	return content.map((block) =>
		block.type === "image" ? { type: "text", text: PRUNED_IMAGE_PLACEHOLDER } : block,
	);
}

function stripImagesFromMessage(message: Message): Message {
	if (message.role === "toolResult") {
		return { ...message, content: replaceImageBlocks(message.content) };
	}
	if (message.role === "user" && Array.isArray(message.content)) {
		return { ...message, content: replaceImageBlocks(message.content) };
	}
	return message;
}

/**
 * Returns `messages` with older historical base64 images replaced by a deterministic text placeholder in fixed
 * batches, leaving every image in the current turn (after the latest assistant message) and the newest
 * `KEEP_RECENT_IMAGES` historical image-bearing messages untouched.
 */
export function pruneHistoricalImageMessages(
	messages: readonly Message[],
	keepRecent = KEEP_RECENT_IMAGES,
	batchSize = PRUNE_BATCH_SIZE,
): Message[] | undefined {
	let lastAssistantIndex = -1;
	for (let index = messages.length - 1; index >= 0; index--) {
		const message = messages[index];
		if (message !== undefined && message.role === "assistant") {
			lastAssistantIndex = index;
			break;
		}
	}
	if (lastAssistantIndex < 0) return undefined;

	const historicalImageIndices: number[] = [];
	for (let index = 0; index <= lastAssistantIndex; index++) {
		const message = messages[index];
		if (message === undefined) continue;
		if (message.role === "toolResult" && hasImageBlock(message.content)) {
			historicalImageIndices.push(index);
		} else if (message.role === "user" && Array.isArray(message.content) && hasImageBlock(message.content)) {
			historicalImageIndices.push(index);
		}
	}

	const prunableCount = Math.max(0, historicalImageIndices.length - keepRecent);
	const pruneCount = batchSize > 0 ? Math.floor(prunableCount / batchSize) * batchSize : prunableCount;
	if (pruneCount === 0) return undefined;

	const prunedIndices = new Set(historicalImageIndices.slice(0, pruneCount));
	return messages.map((message, index) => (prunedIndices.has(index) ? stripImagesFromMessage(message) : message));
}

/** Prunes historical base64 images from a normalized transcript context while keeping the brand and non-image bytes intact. */
export function pruneHistoricalImages(context: TranscriptContext): TranscriptContext {
	const pruned = pruneHistoricalImageMessages(context.messages);
	if (pruned === undefined) return context;
	return { ...context, messages: pruned };
}
