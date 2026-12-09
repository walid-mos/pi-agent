/**
 * Pure transitions on GoalState. Every invariant (request ticked last, immutable plan without Jev-approved revise/delete,
 * explicit active/blocked/waiting status) lives here.
 */

import {
	boundedGoalText,
	type GoalItem,
	type GoalSnapshot,
	type GoalState,
	MAX_GOAL_ITEMS,
	MAX_GOAL_REQUEST_TEXT,
} from "./state.ts";

export type TickInput = { id: number; outcome: string };

export type TickOutcome = {
	next: GoalState | undefined;
	applied: number[];
	alreadyDone: number[];
	rejected: Array<{ id: number; reason: string }>;
};

const REQUEST_ITEM_TEXT = "Complete the current user request end-to-end (see prompt)";

function snapshotOf(state: GoalState): GoalSnapshot {
	return {
		items: state.items,
		status: state.status,
		...(state.request ? { request: state.request } : {}),
	};
}

function clipRequest(prompt: string | undefined): string | undefined {
	const normalized = prompt?.replace(/\s+/g, " ").trim();
	return normalized ? normalized.slice(0, MAX_GOAL_REQUEST_TEXT) : undefined;
}

export function seedGoal(current: GoalState | undefined, prompt: string | undefined): GoalState {
	const paused = [...(current?.paused ?? [])];
	if (current?.items.some((item) => !item.done)) paused.push(snapshotOf(current));
	const request = clipRequest(prompt);
	return {
		revision: (current?.revision ?? 0) + 1,
		...(request ? { request } : {}),
		items: [{ id: 1, text: REQUEST_ITEM_TEXT, done: false, kind: "request" }],
		status: { kind: "active" },
		...(paused.length ? { paused } : {}),
	};
}

export function declareItems(current: GoalState | undefined, rawItems: readonly string[]): GoalState | undefined {
	const items = rawItems.map((text) => boundedGoalText(text, "item"));
	if (!items.length) throw new Error("goal declare needs at least one item.");
	const existing = current?.items ?? [];
	const seen = new Set(existing.map((item) => item.text.toLowerCase()));
	const added: GoalItem[] = [];
	for (const text of items) {
		if (seen.has(text.toLowerCase())) continue;
		seen.add(text.toLowerCase());
		added.push({
			id: (existing.at(-1)?.id ?? 0) + added.length + 1,
			text,
			done: false,
		});
	}
	if (!added.length) return undefined;
	if (existing.length + added.length > MAX_GOAL_ITEMS) throw new Error(`goal: limit is ${MAX_GOAL_ITEMS} items.`);
	return {
		...(current?.request ? { request: current.request } : {}),
		...(current?.paused?.length ? { paused: current.paused } : {}),
		revision: (current?.revision ?? 0) + 1,
		items: [...existing, ...added],
		status: { kind: "active" },
	};
}

export function applyTicks(current: GoalState | undefined, ticks: readonly TickInput[] | undefined): TickOutcome {
	if (!current || !ticks?.length) throw new Error("goal tick needs an active checklist and at least one verified item.");
	const seen = new Set<number>();
	for (const entry of ticks) {
		if (seen.has(entry.id)) throw new Error("goal tick: each item may appear only once per call.");
		seen.add(entry.id);
		if (!current.items.some((item) => item.id === entry.id)) {
			throw new Error(`goal tick: item #${entry.id} is not on this branch.`);
		}
		boundedGoalText(entry.outcome, "outcome");
	}

	const alreadyDone: number[] = [];
	const candidates: TickInput[] = [];
	for (const entry of ticks) {
		const existing = current.items.find((item) => item.id === entry.id);
		if (existing?.done) alreadyDone.push(entry.id);
		else candidates.push({ id: entry.id, outcome: boundedGoalText(entry.outcome, "outcome") });
	}

	// Concrete items apply before the request item so a single batch can finish the last task and close the request.
	const ordered = [...candidates].sort((left, right) => {
		const leftReq = current.items.some((item) => item.id === left.id && item.kind === "request");
		const rightReq = current.items.some((item) => item.id === right.id && item.kind === "request");
		return Number(leftReq) - Number(rightReq);
	});

	let state = current;
	const applied: number[] = [];
	const rejected: Array<{ id: number; reason: string }> = [];

	for (const entry of ordered) {
		const target = state.items.find((item) => item.id === entry.id);
		if (!target || target.done) continue;
		if (
			target.kind === "request" &&
			(!state.items.some((item) => item.kind !== "request") ||
				state.items.some((item) => item.kind !== "request" && !item.done))
		) {
			rejected.push({ id: entry.id, reason: "verify and tick every concrete task before closing the request" });
			continue;
		}
		state = {
			...state,
			revision: state.revision + 1,
			status: { kind: "active" },
			items: state.items.map((item) => (item.id === entry.id ? { ...item, done: true, outcome: entry.outcome } : item)),
		};
		applied.push(entry.id);
	}

	return {
		next: state === current ? undefined : state,
		applied,
		alreadyDone,
		rejected,
	};
}

export function setGoalStatus(current: GoalState | undefined, kind: "blocked" | "waiting", rawReason: string | undefined): GoalState | undefined {
	if (!current) throw new Error(`goal ${kind === "blocked" ? "block" : "wait"} needs a declared checklist.`);
	const reason = boundedGoalText(rawReason, "reason");
	if (current.status.kind === kind && current.status.reason === reason) return undefined;
	return {
		...current,
		revision: current.revision + 1,
		status: { kind, reason },
	};
}

export function resumeGoal(current: GoalState | undefined): GoalState | undefined {
	if (!current || current.status.kind === "active") return undefined;
	return {
		...current,
		revision: current.revision + 1,
		status: { kind: "active" },
	};
}

export function activatePaused(current: GoalState | undefined, id: number | undefined): GoalState {
	if (!current || typeof id !== "number" || !Number.isSafeInteger(id) || !current.paused?.length) {
		throw new Error("goal activate needs an existing paused goal number.");
	}
	const selected = current.paused[id - 1];
	if (!selected) throw new Error("goal activate needs an existing paused goal number.");
	const paused = current.paused.filter((_entry, index) => index !== id - 1);
	if (current.items.some((item) => !item.done)) paused.push(snapshotOf(current));
	return {
		revision: current.revision + 1,
		...(selected.request ? { request: selected.request } : {}),
		items: selected.items,
		status: selected.status,
		...(paused.length ? { paused } : {}),
	};
}

export function deleteGoal(current: GoalState): GoalState {
	return {
		revision: current.revision + 1,
		items: [],
		status: { kind: "active" },
		...(current.paused?.length ? { paused: current.paused } : {}),
	};
}

/**
 * Replaces open concrete items with `rawItems`, preserving all completed items, the request item, and any open items
 * whose text matches (keeping their IDs).
 */
export function revisePlan(current: GoalState, rawItems: readonly string[]): GoalState {
	const wanted = rawItems.map((text) => boundedGoalText(text, "item"));
	if (!wanted.length) throw new Error("goal revise needs at least one remaining item.");

	const kept: GoalItem[] = [];
	const seen = new Set<string>();
	for (const item of current.items) {
		if (item.kind === "request" || item.done) {
			kept.push(item);
			seen.add(item.text.toLowerCase());
		}
	}

	const openByText = new Map<string, GoalItem>();
	for (const item of current.items) {
		if (!item.done && item.kind !== "request") openByText.set(item.text.toLowerCase(), item);
	}

	let maxId = current.items.reduce((max, item) => Math.max(max, item.id), 0);
	const added: GoalItem[] = [];
	for (const text of wanted) {
		const key = text.toLowerCase();
		if (seen.has(key)) continue;
		seen.add(key);
		const reused = openByText.get(key);
		if (reused) added.push(reused);
		else {
			maxId += 1;
			added.push({ id: maxId, text, done: false });
		}
	}

	const items = [...kept, ...added];
	if (items.length > MAX_GOAL_ITEMS) throw new Error(`goal: limit is ${MAX_GOAL_ITEMS} items.`);
	return {
		...current,
		revision: current.revision + 1,
		items,
		status: { kind: "active" },
	};
}
