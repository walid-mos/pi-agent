// Known-bug regression tests for the checkpoint extension (DA-407 forensic audit).
//
// Run from the repository root with `node --test extensions/checkpoint/index.test.ts`.

import assert from "node:assert/strict";
import { test } from "node:test";
import type { ExtensionAPI, ExtensionContext, SessionEntry, SessionProjection, TurnEndEvent } from "@earendil-works/pi-coding-agent";

import { itemsOf } from "./entries.ts";
import { renderLedger } from "./ledger.ts";
import { ENTRY_TYPE, Machine, type MachineRecord } from "./machine.ts";
import { pruneBatch } from "./prune.ts";

let nextId = 1;
function idOf(prefix: string): string {
	return `${prefix}-${nextId++}`;
}

function makeReadPair(path: string, body: string, opts?: { offset?: number; limit?: number }): SessionEntry[] {
	const callId = idOf("call");
	const args: Record<string, unknown> = { path };
	if (opts?.offset !== undefined) args.offset = opts.offset;
	if (opts?.limit !== undefined) args.limit = opts.limit;
	const assistant = {
		type: "message",
		id: idOf("a"),
		parentId: null,
		timestamp: "2026-12-08T22:00:00.000Z",
		message: {
			role: "assistant",
			content: [{ type: "toolCall", id: callId, name: "read", arguments: args }],
		},
	} as unknown as SessionEntry;
	const result = {
		type: "message",
		id: idOf("r"),
		parentId: assistant.id,
		timestamp: "2026-12-08T22:00:01.000Z",
		message: {
			role: "toolResult",
			toolCallId: callId,
			toolName: "read",
			content: [{ type: "text", text: body }],
			isError: false,
		},
	} as unknown as SessionEntry;
	return [assistant, result];
}

function makeHistoryReadPair(targetEntryId: string, body: string): SessionEntry[] {
	const callId = idOf("hcall");
	const assistant = {
		type: "message",
		id: idOf("ha"),
		parentId: null,
		timestamp: "2026-12-08T22:05:00.000Z",
		message: {
			role: "assistant",
			content: [{ type: "toolCall", id: callId, name: "history_read", arguments: { entry: targetEntryId } }],
		},
	} as unknown as SessionEntry;
	const result = {
		type: "message",
		id: idOf("hr"),
		parentId: assistant.id,
		timestamp: "2026-12-08T22:05:01.000Z",
		message: {
			role: "toolResult",
			toolCallId: callId,
			toolName: "history_read",
			content: [{ type: "text", text: body }],
			isError: false,
		},
	} as unknown as SessionEntry;
	return [assistant, result];
}

function makeUserEntry(text: string): SessionEntry {
	return {
		type: "message",
		id: idOf("u"),
		parentId: null,
		timestamp: "2026-12-08T21:55:00.000Z",
		message: { role: "user", content: [{ type: "text", text }] },
	} as unknown as SessionEntry;
}

function makeCustomRecord(data: MachineRecord): SessionEntry {
	return {
		type: "custom",
		id: idOf("c"),
		parentId: null,
		timestamp: "2026-12-08T22:03:00.000Z",
		customType: ENTRY_TYPE,
		data,
	} as unknown as SessionEntry;
}

function projectionOf(entries: SessionEntry[]): SessionProjection {
	const projected = entries
		.filter((entry) => entry.type === "message")
		.map((entry) => ({
			sourceEntry: entry,
			messages: [(entry as Extract<SessionEntry, { type: "message" }>).message],
		}));
	return {
		entries: projected,
		messages: projected.flatMap((entry) => entry.messages),
	} as unknown as SessionProjection;
}

test("pruneBatch keeps the latest reads of skills, DESIGN.md, templates, and manifest intact while stubbing ordinary files and superseded copies", () => {
	const big = "x".repeat(4_000);
	const designOld = makeReadPair("/Users/test/.config/pi/pi-nextnode/skills/nextnode-branding/DESIGN.md", `old ${big}`);
	const designLatest = makeReadPair("/Users/test/.config/pi/pi-nextnode/skills/nextnode-branding/DESIGN.md", `new ${big}`);
	const templateRead = makeReadPair("/Users/test/.config/pi/pi-nextnode/skills/nextnode-branding/assets/design-system/templates/app.html", big);
	const skillRead = makeReadPair("/Users/test/.config/pi/pi-accor/skills/accor-ship/SKILL.md", big);
	const refRead = makeReadPair("/Users/test/.config/pi/pi-accor/skills/accor-ship/references/evidence-report.md", big);
	const agentsRead = makeReadPair("/Users/test/repo/apps/menu-compliance/front/AGENTS.md", big);
	const manifestRead = makeReadPair("/Users/test/repo/.pi/acceptance/da-407/manifest.md", big);
	const sourceRead = makeReadPair("/Users/test/repo/src/Table.tsx", big);
	// Tail filler to push earlier entries outside the 30k-token unpruned tail.
	const tailEntries = Array.from({ length: 12 }, (_, i) => makeReadPair(`/Users/test/repo/src/tail-${i}.ts`, "t".repeat(12_000))).flat();

	const all = [
		makeUserEntry("Build the DA-407 acceptance report."),
		...designOld,
		...designLatest,
		...templateRead,
		...skillRead,
		...refRead,
		...agentsRead,
		...manifestRead,
		...sourceRead,
		...tailEntries,
	];

	const batch = pruneBatch(projectionOf(all), 30_000);
	const stubbedIds = new Set(batch.drafts.map((draft) => draft.targetId));

	assert.equal(stubbedIds.has(designLatest[1].id), false, "latest DESIGN.md read must not be pruned");
	assert.equal(stubbedIds.has(templateRead[1].id), false, "templates/app.html read must not be pruned");
	assert.equal(stubbedIds.has(skillRead[1].id), false, "SKILL.md read must not be pruned");
	assert.equal(stubbedIds.has(refRead[1].id), false, "references/*.md read must not be pruned");
	assert.equal(stubbedIds.has(agentsRead[1].id), false, "AGENTS.md read must not be pruned");
	assert.equal(stubbedIds.has(manifestRead[1].id), false, "manifest.md read must not be pruned");

	assert.equal(stubbedIds.has(sourceRead[1].id), true, "ordinary source file read should still be pruned");
	assert.equal(stubbedIds.has(designOld[1].id), true, "superseded earlier read of DESIGN.md may be pruned");
});

test("pruneBatch counts pruned image blocks in savedTokens", () => {
	const callId = idOf("imgcall");
	const assistant = {
		type: "message",
		id: idOf("a"),
		parentId: null,
		timestamp: "2026-12-08T22:00:00.000Z",
		message: {
			role: "assistant",
			content: [{ type: "toolCall", id: callId, name: "read", arguments: { path: "/tmp/screen.png" } }],
		},
	} as unknown as SessionEntry;
	const imageResult = {
		type: "message",
		id: idOf("r"),
		parentId: assistant.id,
		timestamp: "2026-12-08T22:00:01.000Z",
		message: {
			role: "toolResult",
			toolCallId: callId,
			toolName: "read",
			content: [
				{ type: "text", text: "Read image file [image/png]" },
				{ type: "image", data: "A".repeat(40_000), mimeType: "image/png" },
			],
			isError: false,
		},
	} as unknown as SessionEntry;
	const tailEntries = Array.from({ length: 10 }, (_, i) => makeReadPair(`/Users/test/repo/src/img-tail-${i}.ts`, "t".repeat(12_000))).flat();
	const batch = pruneBatch(projectionOf([makeUserEntry("Inspect screenshot"), assistant, imageResult, ...tailEntries]), 30_000);

	assert.equal(batch.drafts.length, 1, "image-only tool result before tail should be pruned");
	assert.equal(batch.drafts[0].targetId, imageResult.id, "only the image tool result should be pruned");
	assert.ok(batch.savedTokens >= 1_000, `expected savedTokens to include pruned image tokens, got ${batch.savedTokens}`);
});

test("renderLedger preserves active instructions and templates in a dedicated section even after many source reads", () => {
	const entries: SessionEntry[] = [
		makeUserEntry("Build DA-407 report using NextNode"),
		...makeReadPair("/Users/test/.config/pi/pi-nextnode/skills/nextnode-branding/DESIGN.md", "design tokens"),
		...makeReadPair("/Users/test/.config/pi/pi-nextnode/skills/nextnode-branding/assets/design-system/templates/app.html", "<html></html>"),
		...makeReadPair("/Users/test/.config/pi/pi-accor/skills/accor-ship/SKILL.md", "ship rules"),
		...makeReadPair("/Users/test/repo/.pi/acceptance/da-407/manifest.md", "| ID |"),
	];
	// Read 40 unrelated source files afterward to overflow the 5% Read budget.
	for (let i = 0; i < 40; i++) {
		entries.push(...makeReadPair(`/Users/test/repo/apps/menu-compliance/front/src/components/VeryLongComponentNameNumber${i}.tsx`, "code"));
	}

	const ledger = renderLedger(itemsOf(entries), 2_000, "/Users/test/repo\nHEAD: abc123");

	assert.match(ledger, /## Active instructions & templates/);
	assert.ok(ledger.includes("DESIGN.md"), "DESIGN.md must remain listed in ledger");
	assert.ok(ledger.includes("templates/app.html"), "templates/app.html must remain listed in ledger");
	assert.ok(ledger.includes("accor-ship/SKILL.md"), "SKILL.md must remain listed in ledger");
	assert.ok(ledger.includes("manifest.md"), "manifest.md must remain listed in ledger");
});

function makeHarness(branch: SessionEntry[], initialActiveTools: string[], tokens: number) {
	let activeTools = [...initialActiveTools];
	const notifications: { text: string; level: string }[] = [];
	const deferredToolDefs = initialActiveTools.map((name) => ({
		name,
		exposure: name.startsWith("mcp__") ? "deferred" : "direct",
	}));
	let streamCalls = 0;

	const pi = {
		getSettings: () => ({}),
		getThinkingLevel: () => "medium",
		getAllTools: () => deferredToolDefs,
		getActiveTools: () => activeTools,
		setActiveTools: (next: string[]) => {
			activeTools = [...next];
		},
		appendEntry: (_type: string, data: MachineRecord) => {
			branch.push(makeCustomRecord(data));
		},
		exec: async () => ({ code: 0, stdout: "main\n", stderr: "" }),
	} as unknown as ExtensionAPI;

	const ctx = {
		cwd: "/tmp",
		model: { provider: "magpie", id: "group/router", contextWindow: 1_000_000, maxTokens: 64_000 },
		ui: {
			setStatus: () => {},
			notify: (text: string, level: string) => notifications.push({ text, level }),
		},
		isIdle: () => false,
		getContextUsage: () => ({ tokens }),
		sessionManager: {
			getBranch: () => branch,
			getLeafId: () => branch[branch.length - 1]?.id ?? null,
			getSessionId: () => "sess-test",
			buildSessionProjection: () => projectionOf(branch),
		},
		modelRegistry: {
			find: () => ({ provider: "magpie", id: "group/router", contextWindow: 1_000_000, maxTokens: 64_000 }),
			streamSimple: () => {
				streamCalls++;
				return {
					result: async () => ({
						role: "assistant",
						stopReason: "stop",
						content: [
							{
								type: "text",
								text: "<state>\n## Current request\nTest\n## Told to the user\nNone\n## Current work\nWorking\n## Next actions\nContinue\n</state>",
							},
						],
					}),
				};
			},
		},
	} as unknown as ExtensionContext;

	return {
		pi,
		ctx,
		getActiveTools: () => activeTools,
		getStreamCalls: () => streamCalls,
		notifications,
	};
}

test("Machine escalates to background checkpoint instead of pruning a third consecutive time", async () => {
	// Enough conversation before the verbatim tail so tooLittleToReplace passes (>= 46.6k tokens).
	const bigReads = Array.from({ length: 18 }, (_, i) => makeReadPair(`/Users/test/repo/src/file-${i}.ts`, "z".repeat(20_000))).flat();
	const branch: SessionEntry[] = [
		makeUserEntry("Implement DA-407"),
		...bigReads,
		makeCustomRecord({ kind: "prune", tokensAfter: 130_000 }),
		makeCustomRecord({ kind: "prune", tokensAfter: 135_000 }),
		...makeReadPair("/Users/test/repo/src/tail.ts", "y".repeat(60_000)),
	];

	const harness = makeHarness(branch, ["read", "bash"], 195_000);
	const machine = new Machine(harness.pi);
	machine.restore(harness.ctx);

	const event = { outcome: "completed", entries: [] } as unknown as TurnEndEvent;
	const result = await machine.onTurnEnd(event, harness.ctx);

	assert.equal(result, undefined, "third due prune must not emit another prune batch");
	assert.equal(machine.current.kind, "precomputing", "third due prune must escalate immediately to background checkpoint");
	await machine.current.job.done;
	assert.equal(harness.getStreamCalls(), 1, "escalated checkpoint should call streamSimple to build the checkpoint");
	assert.equal(machine.current.kind, "ready", "escalated background checkpoint should settle to ready");
});

test("Machine escalates immediately when history_read thrash re-reads pruned entries", async () => {
	const bigReads = Array.from({ length: 18 }, (_, i) => makeReadPair(`/Users/test/repo/src/file-${i}.ts`, "z".repeat(20_000))).flat();
	const branch: SessionEntry[] = [
		makeUserEntry("Implement DA-407"),
		...bigReads,
		makeCustomRecord({ kind: "prune", tokensAfter: 130_000 }),
		...makeHistoryReadPair(bigReads[1].id, "z".repeat(20_000)),
		...makeHistoryReadPair(bigReads[3].id, "z".repeat(20_000)),
		...makeHistoryReadPair(bigReads[5].id, "z".repeat(20_000)),
		...makeReadPair("/Users/test/repo/src/tail.ts", "y".repeat(60_000)),
	];

	const harness = makeHarness(branch, ["read", "bash"], 195_000);
	const machine = new Machine(harness.pi);
	machine.restore(harness.ctx);

	const event = { outcome: "completed", entries: [] } as unknown as TurnEndEvent;
	const result = await machine.onTurnEnd(event, harness.ctx);

	assert.equal(result, undefined, "prune-reread thrash must not trigger another prune batch");
	assert.equal(machine.current.kind, "precomputing", "prune-reread thrash must escalate to background checkpoint");
});

test("Machine keeps deferred MCP tools active across a checkpoint commit", async () => {
	const bigReads = Array.from({ length: 18 }, (_, i) => makeReadPair(`/Users/test/repo/src/file-${i}.ts`, "z".repeat(20_000))).flat();
	const branch: SessionEntry[] = [
		makeUserEntry("Check Jira and browser"),
		...bigReads,
		...makeReadPair("/Users/test/repo/src/tail.ts", "y".repeat(60_000)),
	];

	const tools = ["read", "bash", "mcp__e2e__open_session", "mcp__magpie__jira__executeRead"];
	const harness = makeHarness(branch, tools, 290_000);
	const machine = new Machine(harness.pi);
	machine.restore(harness.ctx);

	const event = { outcome: "completed", entries: [] } as unknown as TurnEndEvent;
	const result = await machine.onTurnEnd(event, harness.ctx);

	assert.ok(result, "foreground checkpoint at ceiling should commit");
	assert.deepEqual(
		harness.getActiveTools(),
		tools,
		"deferred MCP tools already loaded via tool_search must stay active across checkpoint commits",
	);
});

test("renderLedger isolates Herdr <hc> relay messages so worker chatter cannot evict human prompts or bloat the ledger", () => {
	const humanFirst = makeUserEntry("Deliver the feature with strict visual parity and zero rework rows.");
	const humanLatest = makeUserEntry("Fix every rework row before building the report.");
	const hcNoise = Array.from({ length: 60 }, (_, i) =>
		makeUserEntry(`<hc from="t2k${i} worker-${i}">Completed step ${i} ${"detail ".repeat(180)}</hc>`),
	);
	const items = itemsOf([humanFirst, ...hcNoise, humanLatest]);
	const ledger = renderLedger(items, 4_000, "HEAD: abc1234");

	assert.ok(ledger.includes("Deliver the feature with strict visual parity"), "original human prompt must survive 60 <hc> messages");
	assert.ok(ledger.includes("Fix every rework row before building the report."), "latest human prompt must stay verbatim");
	assert.ok(ledger.includes("## Agent messages"), "agent relay messages should be placed in their own bounded section");
	assert.ok(ledger.includes("older agent messages left out"), "excess <hc> chatter must be capped to prevent ledger bloat");
	assert.ok(ledger.length < 20_000, `ledger length ${ledger.length} should stay well below the token budget cap`);
});
