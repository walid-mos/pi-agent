// Regression tests for the tool-search extension when matching MCP tools are already active.
//
// Run from the repository root with `node --test extensions/tool-search/index.test.ts`.

import assert from "node:assert/strict";
import { test } from "node:test";
import type { ExtensionAPI, ToolInfo, ToolResultEvent, ToolResultEventResult } from "@earendil-works/pi-coding-agent";

import registerToolSearch from "./index.ts";

function makeTool(name: string, description: string, exposure: ToolInfo["exposure"]): ToolInfo {
	return {
		name,
		description,
		parameters: { type: "object", properties: {} },
		exposure,
		sourceInfo: { source: "test", kind: "extension" },
	} as unknown as ToolInfo;
}

type ToolResultHandler = (event: ToolResultEvent) => ToolResultEventResult | undefined;

function makeHarness(allTools: ToolInfo[], active: string[]) {
	let handler: ToolResultHandler | undefined;
	const pi = {
		on(event: string, fn: ToolResultHandler) {
			if (event === "tool_result") handler = fn;
		},
		getActiveTools: () => [...active],
		getAllTools: () => allTools,
	} as unknown as ExtensionAPI;

	registerToolSearch(pi);
	assert.ok(handler, "tool_result handler must be registered");
	return handler;
}

test("tool_search result reports already-active MCP tools instead of 'No matching tools found.'", () => {
	const tools = [
		makeTool("mcp__magpie__jira__getJiraIssue", "[magpie] Read a Jira issue by key.", "direct"),
		makeTool("mcp__magpie__jira__transitionJiraIssue", "[magpie] Move a Jira issue through its workflow.", "deferred"),
		makeTool("mcp__e2e__open_session", "[e2e] Open a browser session.", "deferred"),
	];
	const handler = makeHarness(tools, [
		"read",
		"bash",
		"tool_search",
		"mcp__magpie__jira__getJiraIssue",
		"mcp__magpie__jira__transitionJiraIssue",
	]);

	// Case 1: built-in tool_search loaded transitionJiraIssue; getJiraIssue was already active.
	const partial = handler({
		type: "tool_result",
		toolCallId: "c1",
		toolName: "tool_search",
		input: { query: "magpie jira issue transition" },
		content: [{ type: "text", text: "Loaded 1 tool. They are available from your next call:\n- mcp__magpie__jira__transitionJiraIssue: [magpie] Move a Jira issue." }],
		details: { loaded: ["mcp__magpie__jira__transitionJiraIssue"] },
		isError: false,
	} as unknown as ToolResultEvent);
	const partialText = partial?.content?.[0]?.type === "text" ? partial.content[0].text : "";
	assert.ok(partialText.includes("Loaded 1 tool"), `expected loaded summary, got: ${partialText}`);
	assert.ok(partialText.includes("Already active tools also matching your query"));
	assert.ok(partialText.includes("mcp__magpie__jira__getJiraIssue"));
	assert.ok(!partialText.split("Already active")[1].includes("mcp__magpie__jira__transitionJiraIssue"));

	// Case 2: built-in tool_search returned "No matching tools found." because all Magpie Jira tools are active.
	const empty = handler({
		type: "tool_result",
		toolCallId: "c2",
		toolName: "tool_search",
		input: { query: "magpie" },
		content: [{ type: "text", text: "No matching tools found." }],
		details: { loaded: [] },
		isError: false,
	} as unknown as ToolResultEvent);
	const emptyText = empty?.content?.[0]?.type === "text" ? empty.content[0].text : "";
	assert.ok(!emptyText.includes("No matching tools found."), "must not mislead the model when matching tools are active");
	assert.ok(emptyText.includes("Already active tools matching your query"));
	assert.ok(emptyText.includes("mcp__magpie__jira__getJiraIssue"));
	assert.ok(emptyText.includes("mcp__magpie__jira__transitionJiraIssue"));
});

test("tool_search leaves 'No matching tools found.' untouched when no active tool matches", () => {
	const tools = [makeTool("mcp__e2e__open_session", "[e2e] Open a browser session.", "deferred")];
	const handler = makeHarness(tools, ["read", "tool_search"]);
	const res = handler({
		type: "tool_result",
		toolCallId: "c3",
		toolName: "tool_search",
		input: { query: "nonexistent_tool_xyz" },
		content: [{ type: "text", text: "No matching tools found." }],
		details: { loaded: [] },
		isError: false,
	} as unknown as ToolResultEvent);
	assert.equal(res, undefined);
});
