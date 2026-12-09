/**
 * Cache-friendly context injection for the active goal checklist.
 *
 * Each injected checklist is frozen as the goal stood at its anchor (latest compaction summary, before each user
 * message, and inside every Nth tool result), so consecutive model requests within a turn keep an identical prefix
 * for provider prompt caching while keeping open items close to the end of long turns.
 */

import type { ContextEvent, SessionEntry } from "@earendil-works/pi-coding-agent";
import { goalContextText, type GoalState, storedGoal } from "./state.ts";

const GOAL_CONTEXT_TYPE = "goal-context";
const REMINDER_TAG = "goal-checklist";
const TOOL_RESULTS_PER_REMINDER = 10;

type ContextMessage = ContextEvent["messages"][number];
type ToolResultMessage = Extract<ContextMessage, { role: "toolResult" }>;

type ChecklistPlan = {
	atCompaction: GoalState | undefined;
	beforePrompt: Map<number, GoalState>;
	inToolResult: Map<string, GoalState>;
};

function withItems(goal: GoalState | undefined): GoalState | undefined {
	return goal?.items.length ? goal : undefined;
}

function planChecklists(branch: readonly SessionEntry[]): ChecklistPlan {
	let plan: ChecklistPlan = { atCompaction: undefined, beforePrompt: new Map(), inToolResult: new Map() };
	let goal: GoalState | undefined;
	let toolResults = 0;

	for (const entry of branch) {
		goal = withItems(storedGoal(entry) ?? goal);
		if (entry.type === "compaction") {
			plan = { atCompaction: goal, beforePrompt: new Map(), inToolResult: new Map() };
			toolResults = 0;
			continue;
		}
		if (entry.type !== "message" || !goal) continue;
		const { message } = entry;
		if (message.role === "user") {
			plan.beforePrompt.set(message.timestamp, goal);
			toolResults = 0;
			continue;
		}
		if (message.role !== "toolResult") continue;
		toolResults += 1;
		if (toolResults % TOOL_RESULTS_PER_REMINDER === 0) {
			plan.inToolResult.set(message.toolCallId, goal);
		}
	}
	return plan;
}

function anchoredGoal(plan: ChecklistPlan, message: ContextMessage): GoalState | undefined {
	if (message.role === "compactionSummary") return plan.atCompaction;
	if (message.role === "user") return plan.beforePrompt.get(message.timestamp);
	return undefined;
}

function checklistBefore(message: ContextMessage, goal: GoalState): ContextMessage {
	return {
		role: "custom",
		customType: GOAL_CONTEXT_TYPE,
		content: goalContextText(goal),
		display: false,
		timestamp: message.timestamp,
	};
}

function withReminder(message: ToolResultMessage, goal: GoalState): ToolResultMessage {
	return {
		...message,
		content: [
			...message.content,
			{ type: "text", text: `<${REMINDER_TAG}>\n${goalContextText(goal)}\n</${REMINDER_TAG}>` },
		],
	};
}

export function withGoalChecklists(messages: ContextMessage[], branch: readonly SessionEntry[]): ContextMessage[] {
	const plan = planChecklists(branch);
	return messages.flatMap((message) => {
		const anchored = anchoredGoal(plan, message);
		if (anchored) return [checklistBefore(message, anchored), message];
		if (message.role !== "toolResult") return [message];
		const reminded = plan.inToolResult.get(message.toolCallId);
		return [reminded ? withReminder(message, reminded) : message];
	});
}
