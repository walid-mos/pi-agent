/**
 * Enriches `tool_search` results with already-active matching tools.
 *
 * Pi's built-in `tool_search` searches only unloaded deferred tools and returns "No matching tools found." when every
 * matching MCP tool is already direct or loaded earlier, which made agents conclude a connected MCP server was down.
 */

import type { ExtensionAPI, ToolInfo } from "@earendil-works/pi-coding-agent";

const DEFAULT_LIMIT = 8;

const STOP_WORDS = new Set([
	"a",
	"an",
	"and",
	"are",
	"as",
	"at",
	"be",
	"by",
	"for",
	"from",
	"in",
	"is",
	"it",
	"of",
	"on",
	"or",
	"that",
	"the",
	"this",
	"to",
	"with",
]);

function tokenize(text: string): string[] {
	return text
		.replace(/([a-z0-9])([A-Z])/g, "$1 $2")
		.replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
		.toLowerCase()
		.split(/[^a-z0-9]+/)
		.filter((term) => term.length > 0 && !STOP_WORDS.has(term));
}

function firstLine(text: string): string {
	return text.trim().split(/\r?\n/)[0] ?? "";
}

export function matchActiveTools(
	allTools: readonly ToolInfo[],
	activeNames: ReadonlySet<string>,
	newlyLoaded: ReadonlySet<string>,
	query: string,
	limit: number,
): ToolInfo[] {
	const queryTerms = [...new Set(tokenize(query))];
	if (queryTerms.length === 0) return [];
	const normalizedQuery = query.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_");
	const scored: Array<{ tool: ToolInfo; exact: boolean; covered: number; score: number }> = [];

	for (const tool of allTools) {
		if (!activeNames.has(tool.name) || newlyLoaded.has(tool.name) || tool.name === "tool_search") continue;
		const nameTerms = new Set(tokenize(tool.name));
		const descTerms = new Set(tokenize(tool.description ?? ""));
		const nsTerms = new Set(
			tool.namespace ? tokenize([tool.namespace.name, tool.namespace.description ?? ""].join(" ")) : [],
		);
		let covered = 0;
		let score = 0;
		for (const term of queryTerms) {
			const inName = nameTerms.has(term);
			const inNs = nsTerms.has(term);
			const inDesc = descTerms.has(term);
			if (inName || inNs || inDesc) {
				covered += 1;
				score += (inName ? 3 : 0) + (inNs ? 2 : 0) + (inDesc ? 1 : 0);
			}
		}
		if (score === 0) continue;
		const normName = tool.name.toLowerCase();
		const exact = normName === normalizedQuery || normName.endsWith(`__${normalizedQuery}`);
		scored.push({ tool, exact, covered, score });
	}

	return scored
		.sort(
			(a, b) =>
				Number(b.exact) - Number(a.exact) ||
				b.covered - a.covered ||
				b.score - a.score ||
				a.tool.name.localeCompare(b.tool.name),
		)
		.slice(0, limit)
		.map((entry) => entry.tool);
}

export default function (pi: ExtensionAPI): void {
	pi.on("tool_result", (event) => {
		if (event.toolName !== "tool_search" || event.isError) return;
		const query = typeof event.input.query === "string" ? event.input.query : "";
		if (!query.trim()) return;
		const limitRaw = event.input.limit;
		const limit = typeof limitRaw === "number" && Number.isInteger(limitRaw) && limitRaw > 0 ? limitRaw : DEFAULT_LIMIT;

		const details = (event.details && typeof event.details === "object" ? event.details : {}) as {
			loaded?: unknown;
		};
		const loaded = Array.isArray(details.loaded)
			? details.loaded.filter((item): item is string => typeof item === "string")
			: [];
		const active = new Set(pi.getActiveTools());
		const alreadyActive = matchActiveTools(pi.getAllTools(), active, new Set(loaded), query, limit);
		if (alreadyActive.length === 0) return;

		const activeLines = alreadyActive.map((tool) => `- ${tool.name}: ${firstLine(tool.description ?? "")}`).join("\n");
		const existingText = event.content
			.filter((block): block is { type: "text"; text: string } => block.type === "text")
			.map((block) => block.text)
			.join("\n");

		const text =
			loaded.length === 0
				? `No unloaded tools matched. Already active tools matching your query (call them directly):\n${activeLines}`
				: `${existingText}\n\nAlready active tools also matching your query (call them directly):\n${activeLines}`;

		return {
			content: [{ type: "text" as const, text }],
			details: { ...details, loaded, alreadyActive: alreadyActive.map((tool) => tool.name) },
		};
	});
}
