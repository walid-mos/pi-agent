// Unit tests for the goal extension (checklist invariants, cache-friendly injection, Jev-only judge, anti-abandon stop-gate).
//
// Run from the repository root with `node --test extensions/goal/index.test.ts`.

import assert from "node:assert/strict";
import { test } from "node:test";
import type {
	ContextEvent,
	ExtensionAPI,
	ExtensionContext,
	ExtensionToolContext,
	InputEvent,
	SessionEntry,
	Theme,
	ToolDefinition,
	TurnEndEvent,
} from "@earendil-works/pi-coding-agent";

import { visibleWidth } from "@earendil-works/pi-tui";
import { withGoalChecklists } from "./context.ts";
import { createGoalExtension, MAX_CONSECUTIVE_NUDGES } from "./index.ts";
import { type AskJevFn, buildJudgeDossier } from "./judge.ts";
import { activeGoal, GOAL_STATE_ENTRY, type GoalState } from "./state.ts";
import { renderGoalWidgetLines } from "./widget.ts";

let seq = 1;
function uid(prefix: string): string {
	return `${prefix}-${seq++}`;
}

function userEntry(text: string, timestamp = Date.now()): SessionEntry {
	return {
		type: "message",
		id: uid("u"),
		parentId: null,
		timestamp: new Date(timestamp).toISOString(),
		message: { role: "user", content: [{ type: "text", text }], timestamp },
	} as unknown as SessionEntry;
}

function toolPair(toolName: string, args: Record<string, unknown>, output: string, isError = false): SessionEntry[] {
	const callId = uid("call");
	const now = Date.now();
	const assistant = {
		type: "message",
		id: uid("a"),
		parentId: null,
		timestamp: new Date(now).toISOString(),
		message: { role: "assistant", content: [{ type: "toolCall", id: callId, name: toolName, arguments: args }], timestamp: now },
	} as unknown as SessionEntry;
	const result = {
		type: "message",
		id: uid("r"),
		parentId: assistant.id,
		timestamp: new Date(now + 1).toISOString(),
		message: {
			role: "toolResult",
			toolCallId: callId,
			toolName,
			content: [{ type: "text", text: output }],
			isError,
			timestamp: now + 1,
		},
	} as unknown as SessionEntry;
	return [assistant, result];
}

function makeHarness(askJevImpl?: AskJevFn) {
	const branch: SessionEntry[] = [];
	const handlers = new Map<string, Array<(event: unknown, ctx: ExtensionContext) => unknown>>();
	const sentMessages: Array<{ message: unknown; options: unknown }> = [];
	const notifications: Array<{ msg: string; level: string }> = [];
	let confirmCalls = 0;
	let registeredTool: ToolDefinition | undefined;

	const pi = {
		on(event: string, handler: (event: unknown, ctx: ExtensionContext) => unknown) {
			const list = handlers.get(event) ?? [];
			list.push(handler);
			handlers.set(event, list);
		},
		registerTool(def: ToolDefinition) {
			registeredTool = def;
		},
		registerCommand() {},
		appendEntry(customType: string, data: unknown) {
			branch.push({
				type: "custom",
				id: uid("c"),
				parentId: null,
				timestamp: new Date().toISOString(),
				customType,
				data,
			} as unknown as SessionEntry);
		},
		sendMessage(message: unknown, options: unknown) {
			sentMessages.push({ message, options });
		},
	} as unknown as ExtensionAPI;

	const ctx = {
		hasUI: true,
		sessionManager: {
			getBranch: () => branch,
		},
		ui: {
			setWidget() {},
			notify(msg: string, level: string) {
				notifications.push({ msg, level });
			},
			confirm: async () => {
				confirmCalls += 1;
				return true;
			},
		},
	} as unknown as ExtensionContext;

	createGoalExtension({ askJev: askJevImpl })(pi);
	assert.ok(registeredTool, "goal tool must be registered");

	const emit = (event: string, payload: unknown) => {
		for (const fn of handlers.get(event) ?? []) fn(payload, ctx);
	};

	const callGoal = (params: Record<string, unknown>) =>
		registeredTool!.execute(uid("tc"), params, undefined, undefined, ctx as unknown as ExtensionToolContext);

	return {
		branch,
		emit,
		callGoal,
		sentMessages,
		notifications,
		getConfirmCalls: () => confirmCalls,
	};
}

test("goal enforces concrete tasks before closing request item #1", async () => {
	const h = makeHarness();
	h.emit("input", { type: "input", text: "Fix bugs and verify visually", source: "interactive" } as InputEvent);
	h.branch.push(userEntry("Fix bugs and verify visually"));

	await h.callGoal({ action: "declare", items: ["Fix 57px line height", "Verify in Chromium"] });
	const state1 = activeGoal(h.branch);
	assert.equal(state1?.items.length, 3);
	assert.equal(state1?.items[0].kind, "request");

	// Attempting to close #1 while #2 and #3 are still open must be rejected.
	const premature = await h.callGoal({ action: "tick", ticks: [{ id: 1, outcome: "All done" }] });
	const prematureText = premature.content[0]?.type === "text" ? premature.content[0].text : "";
	assert.ok(prematureText.includes("Not saved: #1"), `expected #1 rejection, got: ${prematureText}`);
	assert.equal(activeGoal(h.branch)?.items[0].done, false);

	// Ticking concrete items + #1 together succeeds in dependency order.
	const done = await h.callGoal({
		action: "tick",
		ticks: [
			{ id: 1, outcome: "Verified end-to-end" },
			{ id: 2, outcome: "Fixed line-height to 20px; pnpm test green" },
			{ id: 3, outcome: "compare-specimens MATCH 12/12" },
		],
	});
	const doneText = done.content[0]?.type === "text" ? done.content[0].text : "";
	assert.ok(doneText.includes("Saved now: #2, #3, #1"));
	assert.ok(activeGoal(h.branch)?.items.every((item) => item.done));
});

test("Jev autonomously approves or rejects revise/delete from factual branch dossier without ever confirming with user", async () => {
	let capturedDossier: unknown;
	let nextChoice: { choice: "approve" | "reject"; confidence: number } = { choice: "reject", confidence: 0.92 };
	const fakeJev: AskJevFn = async (_ctx, state) => {
		capturedDossier = state;
		return {
			model: "jev-test",
			answer: {
				type: "choice",
				choice: nextChoice.choice,
				confidence: nextChoice.confidence,
				probabilities: { approve: nextChoice.choice === "approve" ? nextChoice.confidence : 1 - nextChoice.confidence },
			},
		};
	};

	const h = makeHarness(fakeJev);
	h.emit("input", { type: "input", text: "Fix all 5 UI bugs and prove parity", source: "interactive" } as InputEvent);
	h.branch.push(userEntry("Fix all 5 UI bugs and prove parity"));
	h.branch.push(userEntry('<hc from="t2 worker">worker chatter should never count as human authorization</hc>'));
	h.branch.push(...toolPair("bash", { command: "pnpm test" }, "1 failed: line height 57px != 56px", true));

	await h.callGoal({ action: "declare", items: ["Fix line height", "Run full parity check"] });

	// Lazy revise rejected by Jev — must throw without opening any confirmation dialog.
	await assert.rejects(
		() => h.callGoal({ action: "revise", items: ["Run full parity check"], reason: "Skipping line height for speed" }),
		/Jev \(jev-test\) rejected goal revise/,
	);
	assert.equal(h.getConfirmCalls(), 0, "must never prompt the user with a confirm dialog");

	// Verify the factual dossier excludes <hc> chatter and includes real human prompts + tool evidence + dropped items.
	const dossier = capturedDossier as ReturnType<typeof buildJudgeDossier>;
	assert.deepEqual(dossier.recentHumanMessages, ["Fix all 5 UI bugs and prove parity"]);
	assert.equal(dossier.recentToolEvidence.length, 1);
	assert.equal(dossier.recentToolEvidence[0].isError, true);
	assert.deepEqual(dossier.proposedChange.itemsDropped, ["#2 Fix line height"]);

	// Low-confidence approval (< 0.7) must also be rejected without prompting the user.
	nextChoice = { choice: "approve", confidence: 0.55 };
	await assert.rejects(
		() => h.callGoal({ action: "delete", reason: "Maybe drop" }),
		/did not reach approval confidence/,
	);
	assert.equal(h.getConfirmCalls(), 0);

	// High-confidence Jev approval applies immediately without prompting the user.
	h.branch.push(userEntry("Drop the line height fix, only run parity check"));
	nextChoice = { choice: "approve", confidence: 0.96 };
	const ok = await h.callGoal({
		action: "revise",
		items: ["Run full parity check"],
		reason: "User explicitly asked to drop line height fix",
	});
	const okText = ok.content[0]?.type === "text" ? ok.content[0].text : "";
	assert.ok(okText.includes("approved revise (96% confidence)"));
	assert.equal(h.getConfirmCalls(), 0);
	assert.equal(activeGoal(h.branch)?.items.length, 2); // #1 request + kept concrete item
});

test("agent_end nudges lazy early stops, respects abort/block/wait, wakes on <hc>, and caps consecutive nudges", async () => {
	const h = makeHarness();
	h.emit("input", { type: "input", text: "Complete all items", source: "interactive" } as InputEvent);
	await h.callGoal({ action: "declare", items: ["Step A", "Step B"] });

	// 1. Aborted turn must NOT auto-continue.
	h.emit("turn_end", { type: "turn_end", outcome: "aborted" } as unknown as TurnEndEvent);
	h.emit("agent_end", { type: "agent_end", messages: [] });
	assert.equal(h.sentMessages.length, 0);

	// 2. Completed turn with open items and active status MUST trigger continuation up to MAX_CONSECUTIVE_NUDGES.
	for (let i = 1; i <= MAX_CONSECUTIVE_NUDGES; i += 1) {
		h.emit("turn_end", { type: "turn_end", outcome: "completed" } as unknown as TurnEndEvent);
		h.emit("agent_end", { type: "agent_end", messages: [] });
		assert.equal(h.sentMessages.length, i);
		assert.deepEqual(h.sentMessages[i - 1].options, { triggerTurn: true });
	}
	// Cap reached: next end warns instead of looping forever.
	h.emit("turn_end", { type: "turn_end", outcome: "completed" } as unknown as TurnEndEvent);
	h.emit("agent_end", { type: "agent_end", messages: [] });
	assert.equal(h.sentMessages.length, MAX_CONSECUTIVE_NUDGES);
	assert.ok(h.notifications.some((n) => n.level === "warning"));

	// 3. `goal wait` lets the coordinator yield cleanly for background Herdr workers.
	await h.callGoal({ action: "wait", reason: "Workers running in Herdr" });
	const beforeWait = h.sentMessages.length;
	h.emit("turn_end", { type: "turn_end", outcome: "completed" } as unknown as TurnEndEvent);
	h.emit("agent_end", { type: "agent_end", messages: [] });
	assert.equal(h.sentMessages.length, beforeWait, "waiting goal must not nudge while background workers run");

	// 4. Incoming <hc> notification automatically wakes a waiting goal back to active.
	h.emit("input", { type: "input", text: '<hc from="t2 worker">done</hc>', source: "interactive" } as InputEvent);
	assert.equal(activeGoal(h.branch)?.status.kind, "active");

	// 5. `goal block` stops nudging when a real human decision is needed.
	await h.callGoal({ action: "block", reason: "Waiting for user decision on spec conflict" });
	h.emit("turn_end", { type: "turn_end", outcome: "completed" } as unknown as TurnEndEvent);
	h.emit("agent_end", { type: "agent_end", messages: [] });
	assert.equal(h.sentMessages.length, beforeWait);
});

test("withGoalChecklists anchors checklist at compaction, user prompts, and every 10th tool result", () => {
	const goalState: GoalState = {
		revision: 2,
		request: "Ship cleanly",
		status: { kind: "active" },
		items: [
			{ id: 1, text: "Complete request", done: false, kind: "request" },
			{ id: 2, text: "Run checks", done: false },
		],
	};
	const t0 = 1_700_000_000_000;
	const u = userEntry("Ship cleanly", t0);
	const pairs = Array.from({ length: 10 }, (_, i) => toolPair("bash", { command: `cmd ${i}` }, `ok ${i}`)).flat();
	const branch: SessionEntry[] = [
		{ type: "custom", id: "g1", parentId: null, timestamp: new Date(t0 - 1).toISOString(), customType: GOAL_STATE_ENTRY, data: goalState } as unknown as SessionEntry,
		u,
		...pairs,
	];
	const messages = branch
		.filter((entry): entry is Extract<SessionEntry, { type: "message" }> => entry.type === "message")
		.map((entry) => entry.message) as ContextEvent["messages"];

	const out = withGoalChecklists(messages, branch);
	assert.equal(out[0].role, "custom", "checklist should be injected before the user prompt");
	const lastToolResult = out.at(-1) as Extract<ContextEvent["messages"][number], { role: "toolResult" }>;
	const combinedText = lastToolResult.content.map((b) => (b.type === "text" ? b.text : "")).join("\n");
	assert.ok(combinedText.includes("<goal-checklist>"), "10th tool result must carry inline checklist reminder");
});

test("renderGoalWidgetLines fits wide and narrow (60 col) terminals using theme colors only", () => {
	const identityTheme = { fg: (_role: string, text: string) => text } as unknown as Theme;
	const state: GoalState = {
		revision: 3,
		status: { kind: "active" },
		items: [
			{ id: 1, text: "Complete the current user request end-to-end", done: false, kind: "request" },
			{ id: 2, text: "Fix all visual differences before building the final report", done: true, outcome: "done" },
			{ id: 3, text: "Verify every single acceptance criterion in Chromium desktop 1920x1080", done: false },
		],
	};
	const wide = renderGoalWidgetLines(state, 100, identityTheme);
	assert.equal(wide.length, 2);
	assert.ok(wide.every((line) => visibleWidth(line) <= 100));
	assert.ok(wide[0].includes("1/3"));
	assert.ok(wide[1].includes("#3"));

	const narrow = renderGoalWidgetLines(state, 60, identityTheme);
	assert.equal(narrow.length, 1);
	assert.ok(visibleWidth(narrow[0]) <= 60);
	assert.ok(narrow[0].includes("1/3"));
});
