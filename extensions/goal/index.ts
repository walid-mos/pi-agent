/**
 * goal — branch-local task checklist with cache-friendly reminders, Jev-judged revisions, and an anti-abandon stop-gate.
 *
 * - `goal` tool tracks concrete tasks on the session branch (surviving compactions and `/tree`), requiring every
 *   concrete task to be ticked with observed evidence before closing the request item `#1`.
 * - `revise` and `delete` never pop up a confirmation dialog to the user: Jev (`group/decide` via Magpie) judges them
 *   autonomously from a factual dossier of recent human messages, dropped/kept items, and observed tool results.
 * - `agent_end` refuses lazy early stops: when a turn finishes normally with open items and the goal is neither
 *   `blocked` (waiting on a human decision) nor `waiting` (waiting on a background worker), the extension triggers a
 *   continuation turn (capped at MAX_CONSECUTIVE_NUDGES without progress).
 */

import { StringEnum } from "@earendil-works/pi-ai";
import type {
	AgentActivityOutcome,
	ExtensionAPI,
	ExtensionContext,
	ToolDefinition,
} from "@earendil-works/pi-coding-agent";
import { type Static, Type } from "typebox";

import { askJev } from "../decide/jev.ts";
import { withGoalChecklists } from "./context.ts";
import {
	activatePaused,
	applyTicks,
	declareItems,
	deleteGoal,
	resumeGoal,
	revisePlan,
	seedGoal,
	setGoalStatus,
} from "./edits.ts";
import { type AskJevFn, judgeGoalChange } from "./judge.ts";
import {
	activeGoal,
	boundedGoalText,
	GOAL_STATE_ENTRY,
	goalDeltaText,
	type GoalState,
	goalText,
	isAgentRelayText,
	MAX_GOAL_ITEMS,
	openItemsOf,
} from "./state.ts";
import { renderGoalWidgetLines } from "./widget.ts";

const WIDGET_KEY = "goal-progress";
/** Maximum consecutive automatic continuation turns without a tick/block/wait before stopping and warning the user. */
export const MAX_CONSECUTIVE_NUDGES = 3;

const ACTION_EXAMPLES = {
	declare: { items: ["Implement the change", "Run gates and verify end-to-end"] },
	add: { items: ["Fix the line-height mismatch found in visual check"], reason: "Visual proof revealed 57px vs 56px." },
	start: { items: ["Investigate the unrelated new request"] },
	tick: { ticks: [{ id: 2, outcome: "pnpm test passed (435/435)." }] },
	block: { reason: "Snowflake network policy blocks REC access; user must lift it." },
	wait: { reason: "Waiting on background Herdr workers visual-pme and visual-ll." },
	resume: {},
	activate: { id: 1 },
	status: {},
	revise: { items: ["Verify app-only behaviour; prototype has no counterpart"], reason: "Verified no prototype route exists." },
	delete: { reason: "User asked to drop this task and switch topics." },
} as const;

type GoalAction = keyof typeof ACTION_EXAMPLES;
const ACTIONS = Object.keys(ACTION_EXAMPLES) as GoalAction[];

const ACTION_USAGE = ACTIONS.map((action) => JSON.stringify({ action, ...ACTION_EXAMPLES[action] })).join("\n");

const nonEmptyText = Type.String({ minLength: 1 });
const itemBatch = { minItems: 1, maxItems: MAX_GOAL_ITEMS };

const goalParameters = Type.Object(
	{
		action: Type.Unsafe<GoalAction>(
			StringEnum(ACTIONS, {
				description: "Choose one action and pass only its required fields, as shown in the examples.",
			}),
		),
		ticks: Type.Optional(
			Type.Array(
				Type.Object(
					{
						id: Type.Integer({ minimum: 1, description: "Existing checklist item ID." }),
						outcome: Type.String({
							minLength: 1,
							description: "Observed result and check method (command, DOM read, API check), never just 'done'.",
						}),
					},
					{ additionalProperties: false },
				),
				{ ...itemBatch, description: "For tick only: list of {id, outcome} entries." },
			),
		),
		items: Type.Optional(
			Type.Array(nonEmptyText, {
				...itemBatch,
				description: "For declare, add, start, and revise only: concrete task descriptions.",
			}),
		),
		reason: Type.Optional(
			Type.String({
				minLength: 1,
				description: "For add, block, wait, revise, and delete only: factual justification.",
			}),
		),
		id: Type.Optional(
			Type.Integer({ minimum: 1, description: "For activate only: paused goal number from status." }),
		),
	},
	{ additionalProperties: false },
);

type GoalParams = Static<typeof goalParameters>;

const GOAL_GUIDELINES = [
	"For any multi-step or implementation/verification request, declare concrete goal tasks once with `goal declare` before starting, then work through them using their item IDs. Pure questions leave goals untouched.",
	"Tick each task with `goal tick` as soon as its result is verified, naming the exact observed evidence in `outcome`. Batch ticks with your next tool call; tick the request item `#1` last after every concrete item is verified.",
	"Never shrink or delete a plan to skip unfinished work or rework: add newly discovered work with `goal add`, and use `goal revise` or `goal delete` only when justified by human redirection or verified tool evidence (Jev judges every revise/delete autonomously).",
	"If you stop while goal items remain open without calling `goal wait` (background workers running) or `goal block` (irreducible blocker or human decision needed), the harness will reject the early stop and resume you.",
];

function assertGoalArguments(params: GoalParams): void {
	const required = Object.keys(ACTION_EXAMPLES[params.action]);
	const supplied = Object.keys(params).filter((key) => key !== "action" && Reflect.get(params, key) !== undefined);
	const missing = required.filter((key) => !supplied.includes(key));
	const unexpected = supplied.filter((key) => !required.includes(key));
	if (!missing.length && !unexpected.length) return;
	const parts = [
		...(missing.length ? [`missing ${missing.join(", ")}`] : []),
		...(unexpected.length ? [`unexpected ${unexpected.join(", ")}`] : []),
	];
	throw new Error(
		`goal ${params.action}: ${parts.join("; ")}. Expected: ${JSON.stringify({ action: params.action, ...ACTION_EXAMPLES[params.action] })}`,
	);
}

export type GoalExtensionDeps = {
	askJev?: AskJevFn;
};

export function createGoalExtension(deps: GoalExtensionDeps = {}) {
	const ask = deps.askJev ?? askJev;

	return function registerGoal(pi: ExtensionAPI): void {
		let latestHumanPrompt: string | undefined;
		let lastHumanRevision = -1;
		let lastTurnOutcome: AgentActivityOutcome = "completed";
		let consecutiveNudges = 0;
		let completedDismissed = false;

		const refreshWidget = (ctx: ExtensionContext, state?: GoalState): void => {
			if (!ctx.hasUI) return;
			const current = state ?? activeGoal(ctx.sessionManager.getBranch());
			if (!current?.items.length || (completedDismissed && openItemsOf(current).length === 0)) {
				ctx.ui.setWidget(WIDGET_KEY, undefined);
				return;
			}
			ctx.ui.setWidget(WIDGET_KEY, (_tui, theme) => ({
				render: (width: number) => renderGoalWidgetLines(current, width, theme),
				invalidate: () => {},
			}));
		};

		const resetTransient = (): void => {
			latestHumanPrompt = undefined;
			lastHumanRevision = -1;
			lastTurnOutcome = "completed";
			consecutiveNudges = 0;
			completedDismissed = false;
		};

		pi.on("session_start", (_event, ctx) => {
			resetTransient();
			refreshWidget(ctx);
		});

		pi.on("session_tree", (_event, ctx) => {
			resetTransient();
			refreshWidget(ctx);
		});

		pi.on("session_shutdown", (_event, ctx) => {
			resetTransient();
			if (ctx.hasUI) ctx.ui.setWidget(WIDGET_KEY, undefined);
		});

		pi.on("input", (event, ctx) => {
			if (event.source === "extension") return;
			const trimmed = event.text.trim();
			if (!trimmed) return;
			const current = activeGoal(ctx.sessionManager.getBranch());

			if (isAgentRelayText(trimmed)) {
				// A Herdr worker notification arrived: wake a waiting goal back to active.
				if (current?.status.kind === "waiting") {
					const resumed = resumeGoal(current);
					if (resumed) {
						pi.appendEntry(GOAL_STATE_ENTRY, resumed);
						refreshWidget(ctx, resumed);
					}
				}
				return;
			}

			latestHumanPrompt = trimmed;
			lastHumanRevision = current?.revision ?? 0;
			consecutiveNudges = 0;
			if (current && openItemsOf(current).length === 0) {
				completedDismissed = true;
				refreshWidget(ctx, current);
			}
		});

		pi.on("turn_end", (event) => {
			lastTurnOutcome = event.outcome;
		});

		pi.on("context", (event, ctx) => ({
			messages: withGoalChecklists(event.messages, ctx.sessionManager.getBranch()),
		}));

		pi.on("agent_end", (_event, ctx) => {
			if (lastTurnOutcome !== "completed") return;
			const current = activeGoal(ctx.sessionManager.getBranch());
			if (!current?.items.length) return;
			const open = openItemsOf(current);
			if (open.length === 0) {
				consecutiveNudges = 0;
				return;
			}
			if (current.status.kind === "blocked" || current.status.kind === "waiting") {
				consecutiveNudges = 0;
				return;
			}
			if (consecutiveNudges >= MAX_CONSECUTIVE_NUDGES) {
				if (ctx.hasUI) {
					ctx.ui.notify(
						`Goal still has ${open.length} open item${open.length === 1 ? "" : "s"} after ${MAX_CONSECUTIVE_NUDGES} automatic continuations; pausing for user input.`,
						"warning",
					);
				}
				return;
			}
			consecutiveNudges += 1;
			const list = open.map((item) => `#${item.id} ${item.text}`).join("; ");
			pi.sendMessage(
				{
					customType: "goal-nudge",
					content:
						`[goal] Your turn ended while ${open.length} goal item${open.length === 1 ? " remains" : "s remain"} open (${list}) and the goal is neither blocked nor waiting. ` +
						"Do not stop early or hand back incomplete work: finish and verify the remaining items, call `goal tick` with observed evidence for each, or call `goal wait` (if waiting on background tasks) / `goal block` (if genuinely blocked on a human decision or external failure).",
					display: false,
				},
				{ triggerTurn: true },
			);
		});

		const saveAndRender = (ctx: ExtensionContext, next: GoalState): void => {
			completedDismissed = false;
			consecutiveNudges = 0;
			pi.appendEntry(GOAL_STATE_ENTRY, next);
			refreshWidget(ctx, next);
		};

		const tool: ToolDefinition<typeof goalParameters, { revision?: number }> = {
			name: "goal",
			label: "Goal",
			description:
				"Branch-local task checklist with Jev-judged revisions and an anti-abandon stop-gate. " +
				"`declare` creates the plan once; `add` appends discovered work with a reason; `start` opens a new goal for an unrelated human request; " +
				"`tick` saves `{id, outcome}` for verified tasks (tick `#1` last); `block` records a human decision or irreducible blocker; " +
				"`wait` records that background tasks/workers are running so the turn may yield; `resume` clears block/wait; `activate` switches to a paused goal; " +
				"`status` prints the full checklist; `revise` and `delete` are judged autonomously by Jev from the factual session dossier.\n" +
				`Examples:\n${ACTION_USAGE}`,
			promptSnippet: "Track verified tasks on this branch; Jev judges revise/delete; prevents early stops while items remain open",
			promptGuidelines: GOAL_GUIDELINES,
			parameters: goalParameters,
			executionMode: "sequential",
			async execute(_toolCallId, params, signal, _onUpdate, ctx) {
				assertGoalArguments(params);
				if (signal?.aborted) throw new Error("Goal operation was cancelled; nothing was saved.");

				const branch = ctx.sessionManager.getBranch();
				const current = activeGoal(branch);

				if (params.action === "status") {
					return {
						content: [{ type: "text", text: current?.items.length ? goalText(current) : "No active goal. Declare tasks first." }],
						details: { revision: current?.revision },
					};
				}

				if (params.action === "tick") {
					const outcome = applyTicks(current, params.ticks);
					if (outcome.next) saveAndRender(ctx, outcome.next);
					const report = [
						`\nSaved now: ${outcome.applied.map((id) => `#${id}`).join(", ") || "none"}.`,
						...(outcome.alreadyDone.length ? [`Already done: ${outcome.alreadyDone.map((id) => `#${id}`).join(", ")}.`] : []),
						...(outcome.rejected.length
							? [`Not saved: ${outcome.rejected.map((entry) => `#${entry.id} ${entry.reason}`).join("; ")}.`]
							: []),
					].join("\n");
					const shown = outcome.next ?? current;
					return {
						content: [{ type: "text", text: `${shown ? goalDeltaText(current, shown) : "No active goal."}${report}` }],
						details: { revision: shown?.revision },
					};
				}

				if (params.action === "revise" || params.action === "delete") {
					if (!current?.items.length) throw new Error(`goal ${params.action} needs an active goal.`);
					const reason = boundedGoalText(params.reason, "reason");
					const verdict = await judgeGoalChange(
						ctx,
						branch,
						current,
						{ action: params.action, items: params.items, reason },
						signal,
						ask,
					);
					if (!verdict.approved) throw new Error(verdict.summary);
					const latest = activeGoal(ctx.sessionManager.getBranch());
					if (latest?.revision !== current.revision) {
						throw new Error(`The goal changed during Jev's review (now revision ${latest?.revision ?? "none"}); retry with current state.`);
					}
					const next = params.action === "delete" ? deleteGoal(latest) : revisePlan(latest, params.items ?? []);
					saveAndRender(ctx, next);
					const pct = Math.round(verdict.confidence * 100);
					return {
						content: [
							{
								type: "text",
								text: `${next.items.length ? goalText(next) : "Goal cleared."}\nJev (${verdict.model}) approved ${params.action} (${pct}% confidence).`,
							},
						],
						details: { revision: next.revision },
					};
				}

				if (params.action === "declare") {
					if (
						current?.items.some((item) => !item.done) &&
						current.items.some((item) => item.kind !== "request")
					) {
						throw new Error("This goal already has a plan. Use its existing item IDs, `goal add` for discovered work, or `goal revise`.");
					}
					const needsSeed = !current?.items.some((item) => !item.done);
					const base = needsSeed ? seedGoal(current, latestHumanPrompt) : current;
					const next = declareItems(base, params.items ?? []);
					if (next) saveAndRender(ctx, next);
					const shown = next ?? current;
					return {
						content: [{ type: "text", text: shown ? goalText(shown) : "No active goal." }],
						details: { revision: shown?.revision },
					};
				}

				if (params.action === "start") {
					const isFresh = latestHumanPrompt !== undefined && lastHumanRevision === (current?.revision ?? 0);
					if (current?.items.some((item) => !item.done) && !isFresh) {
						throw new Error("Starting another goal while one is open requires new human input; keep the current checklist.");
					}
					const seeded = seedGoal(current, latestHumanPrompt);
					const next = declareItems(seeded, params.items ?? []);
					if (next) saveAndRender(ctx, next);
					const shown = next ?? seeded;
					return {
						content: [{ type: "text", text: goalText(shown) }],
						details: { revision: shown.revision },
					};
				}

				if (params.action === "add") {
					boundedGoalText(params.reason, "reason");
					if (!current?.items.length) throw new Error("goal add needs an active goal; use `goal declare` first.");
					const next = declareItems(current, params.items ?? []);
					if (next) saveAndRender(ctx, next);
					const shown = next ?? current;
					return {
						content: [{ type: "text", text: goalDeltaText(current, shown) }],
						details: { revision: shown.revision },
					};
				}

				if (params.action === "block" || params.action === "wait") {
					const next = setGoalStatus(current, params.action === "block" ? "blocked" : "waiting", params.reason);
					if (next) saveAndRender(ctx, next);
					const shown = next ?? current;
					return {
						content: [{ type: "text", text: shown ? goalText(shown) : "No active goal." }],
						details: { revision: shown?.revision },
					};
				}

				if (params.action === "resume") {
					const next = resumeGoal(current);
					if (next) saveAndRender(ctx, next);
					const shown = next ?? current;
					return {
						content: [{ type: "text", text: shown ? goalText(shown) : "No active goal." }],
						details: { revision: shown?.revision },
					};
				}

				if (params.action === "activate") {
					const next = activatePaused(current, params.id);
					saveAndRender(ctx, next);
					return {
						content: [{ type: "text", text: goalText(next) }],
						details: { revision: next.revision },
					};
				}

				const exhaustive: never = params.action;
				throw new Error(`Unhandled goal action: ${String(exhaustive)}`);
			},
		};

		pi.registerTool(tool);

		pi.registerCommand("goal", {
			description: "Show the active goal checklist, or declare semicolon-separated tasks",
			handler: async (args, ctx) => {
				const current = activeGoal(ctx.sessionManager.getBranch());
				if (!args.trim()) {
					ctx.ui.notify(current?.items.length ? goalText(current) : "No active goal.", "info");
					return;
				}
				const items = args.split(";").map((part) => part.trim()).filter(Boolean);
				const base = current?.items.some((item) => !item.done) ? current : seedGoal(current, args);
				const next = declareItems(base, items);
				if (next) saveAndRender(ctx, next);
				const shown = next ?? current;
				if (shown) ctx.ui.notify(goalText(shown), "info");
			},
		});

		pi.registerCommand("goal-clear", {
			description: "Clear the active goal checklist on this branch",
			handler: async (_args, ctx) => {
				const current = activeGoal(ctx.sessionManager.getBranch());
				if (!current?.items.length) {
					ctx.ui.notify("No active goal to clear.", "info");
					return;
				}
				const next = deleteGoal(current);
				saveAndRender(ctx, next);
				ctx.ui.notify("Goal cleared on this branch.", "info");
			},
		});
	};
}

export default createGoalExtension();
