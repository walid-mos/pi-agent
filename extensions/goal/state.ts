/**
 * Branch-local goal state persisted as custom session entries, plus formatters for tool output and context injection.
 */

import type { SessionEntry } from "@earendil-works/pi-coding-agent";

export const GOAL_STATE_ENTRY = "goal-state";
export const MAX_GOAL_ITEMS = 40;
export const MAX_GOAL_TEXT = 2_000;
export const MAX_GOAL_REQUEST_TEXT = 600;

export type GoalItem = {
	id: number;
	text: string;
	done: boolean;
	kind?: "request";
	outcome?: string;
};

export type GoalStatus =
	| { kind: "active" }
	| { kind: "blocked"; reason: string }
	| { kind: "waiting"; reason: string };

export type GoalSnapshot = {
	request?: string;
	items: GoalItem[];
	status: GoalStatus;
};

export type GoalState = GoalSnapshot & {
	revision: number;
	paused?: GoalSnapshot[];
};

function isGoalStatus(value: unknown): value is GoalStatus {
	if (!value || typeof value !== "object") return false;
	const kind = Reflect.get(value, "kind");
	if (kind === "active") return true;
	if (kind === "blocked" || kind === "waiting") return typeof Reflect.get(value, "reason") === "string";
	return false;
}

function isGoalItem(value: unknown): value is GoalItem {
	if (!value || typeof value !== "object") return false;
	return (
		Number.isSafeInteger(Reflect.get(value, "id")) &&
		typeof Reflect.get(value, "text") === "string" &&
		typeof Reflect.get(value, "done") === "boolean" &&
		(!Reflect.has(value, "kind") || Reflect.get(value, "kind") === "request") &&
		(!Reflect.has(value, "outcome") || typeof Reflect.get(value, "outcome") === "string")
	);
}

function isGoalSnapshot(value: unknown): value is GoalSnapshot {
	if (!value || typeof value !== "object") return false;
	const items: unknown = Reflect.get(value, "items");
	return (
		Array.isArray(items) &&
		items.length <= MAX_GOAL_ITEMS &&
		items.every(isGoalItem) &&
		isGoalStatus(Reflect.get(value, "status")) &&
		(!Reflect.has(value, "request") || typeof Reflect.get(value, "request") === "string")
	);
}

function isGoalState(value: unknown): value is GoalState {
	if (!isGoalSnapshot(value)) return false;
	const paused: unknown = Reflect.get(value, "paused");
	return (
		Number.isSafeInteger(Reflect.get(value, "revision")) &&
		(!Reflect.has(value, "paused") || (Array.isArray(paused) && paused.every(isGoalSnapshot)))
	);
}

export function storedGoal(entry: SessionEntry | undefined): GoalState | undefined {
	if (entry?.type !== "custom" || entry.customType !== GOAL_STATE_ENTRY) return undefined;
	return isGoalState(entry.data) ? entry.data : undefined;
}

export function activeGoal(branch: readonly SessionEntry[]): GoalState | undefined {
	for (let index = branch.length - 1; index >= 0; index -= 1) {
		const found = storedGoal(branch[index]);
		if (found) return found;
	}
	return undefined;
}

export function boundedGoalText(raw: string | undefined, field: string): string {
	const text = raw?.replace(/\s+/g, " ").trim();
	if (!text) throw new Error(`goal: ${field} must not be empty.`);
	return text.length > MAX_GOAL_TEXT ? `${text.slice(0, MAX_GOAL_TEXT - 1)}…` : text;
}

export function isAgentRelayText(text: string): boolean {
	return /^<hc(?:\s|>)/.test(text.trimStart());
}

export function openItemsOf(state: GoalState): GoalItem[] {
	return state.items.filter((item) => !item.done);
}

export function nextOpenItem(state: GoalState): GoalItem | undefined {
	return (
		state.items.find((item) => !item.done && item.kind !== "request") ??
		state.items.find((item) => !item.done)
	);
}

function itemLine(item: GoalItem): string {
	return `#${item.id} ${item.text}${item.outcome ? ` (${item.outcome})` : ""}`;
}

export function goalDeltaText(previous: GoalState | undefined, next: GoalState): string {
	const before = new Map((previous?.items ?? []).map((item) => [item.id, item]));
	const added = next.items.filter((item) => !before.has(item.id));
	const ticked = next.items.filter((item) => item.done && before.get(item.id)?.done === false);
	const checked = next.items.filter((item) => item.done).length;
	const lines = [`Goal ${checked}/${next.items.length} (revision ${next.revision})`];
	if (added.length) lines.push(`Added: ${added.map(itemLine).join("; ")}`);
	if (ticked.length) lines.push(`Ticked: ${ticked.map(itemLine).join("; ")}`);
	if (next.status.kind === "blocked") lines.push(`Blocked: ${next.status.reason}`);
	if (next.status.kind === "waiting") lines.push(`Waiting: ${next.status.reason}`);
	const nextItem = nextOpenItem(next);
	lines.push(nextItem ? `Next: ${itemLine(nextItem)}` : "All items done; use status for the full checklist.");
	return lines.join("\n");
}

export function goalContextText(state: GoalState): string {
	const open = openItemsOf(state);
	const lines = [`Goal ${state.items.length - open.length}/${state.items.length} (revision ${state.revision})`];
	if (state.request) lines.push(`Request: ${state.request}`);
	lines.push(open.length ? `Open: ${open.map(itemLine).join("; ")}` : "All items done.");
	if (state.status.kind === "blocked") lines.push(`Blocked: ${state.status.reason}`);
	if (state.status.kind === "waiting") lines.push(`Waiting: ${state.status.reason}`);
	if (state.paused?.length) lines.push(`Paused goals: ${state.paused.length} (status lists them).`);
	return lines.join("\n");
}

export function goalText(state: GoalState): string {
	const checked = state.items.filter((item) => item.done).length;
	const lines = [`Goal ${checked}/${state.items.length} (revision ${state.revision})`];
	if (state.request) lines.push(`Request: ${state.request}`);
	for (const item of state.items) {
		lines.push(`- [${item.done ? "x" : " "}] #${item.id} ${item.text}${item.outcome ? ` (${item.outcome})` : ""}`);
	}
	if (state.status.kind === "blocked") lines.push(`Blocked: ${state.status.reason}`);
	if (state.status.kind === "waiting") lines.push(`Waiting: ${state.status.reason}`);
	for (const [index, paused] of (state.paused ?? []).entries()) {
		const title =
			paused.request ?? paused.items.find((item) => !item.done && item.kind !== "request")?.text ?? "Unlabelled goal";
		lines.push(`Paused #${index + 1}: ${title}`);
	}
	return lines.join("\n");
}
