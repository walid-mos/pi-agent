/**
 * Jev-only authority for `goal revise` and `goal delete`.
 *
 * The user never wants confirmation dialogs for plan revisions or deletions: Jev decides autonomously based on a
 * factual dossier extracted directly from the session branch (recent human prompts, exact dropped/kept/added items,
 * and recent observed tool results) rather than trusting the agent's self-reported reason alone.
 */

import type { ExtensionContext, SessionEntry } from "@earendil-works/pi-coding-agent";
import { askJev, type Question } from "../decide/jev.ts";
import { type GoalState, isAgentRelayText } from "./state.ts";

/** Minimum Jev choice confidence required to approve a revise or delete without human intervention. */
export const APPROVE_MIN_CONFIDENCE = 0.7;
/** Number of recent genuine human messages supplied to Jev for scope verification. */
const MAX_HUMAN_MESSAGES = 6;
/** Max characters kept per human message in the Jev dossier. */
const MAX_HUMAN_CHARS = 800;
/** Number of recent tool call + result observations supplied to Jev to verify empirical claims. */
const MAX_TOOL_EVIDENCE = 15;
/** Max characters kept per tool result snippet in the Jev dossier. */
const MAX_TOOL_OUTPUT_CHARS = 320;

export type AskJevFn = typeof askJev;

export type PlanChangeInput = {
	action: "revise" | "delete";
	items?: string[];
	reason: string;
};

export type JudgeVerdict =
	| { approved: true; confidence: number; model: string }
	| { approved: false; confidence: number; model: string; summary: string };

type EvidenceRecord = {
	tool: string;
	target?: string;
	isError: boolean;
	excerpt: string;
};

function clip(text: string, max: number): string {
	const compact = text.replace(/\s+/g, " ").trim();
	return compact.length > max ? `${compact.slice(0, max - 1)}…` : compact;
}

function contentText(content: unknown): string {
	if (typeof content === "string") return content;
	if (!Array.isArray(content)) return "";
	return content
		.filter((block): block is { type: "text"; text: string } => Boolean(block && typeof block === "object" && (block as { type?: unknown }).type === "text" && typeof (block as { text?: unknown }).text === "string"))
		.map((block) => block.text)
		.join("\n");
}

function callTarget(args: Record<string, unknown> | undefined): string | undefined {
	if (!args) return undefined;
	if (typeof args.command === "string") return clip(args.command, 140);
	if (typeof args.path === "string") return args.path;
	if (typeof args.action === "string") return args.action;
	return undefined;
}

/** Extracts genuine human prompts (excluding Herdr `<hc>` relays) and recent tool observations from the branch. */
export function buildJudgeDossier(branch: readonly SessionEntry[], current: GoalState, change: PlanChangeInput) {
	const humanMessages: string[] = [];
	const calls = new Map<string, { name: string; target?: string }>();
	const evidence: EvidenceRecord[] = [];

	for (const entry of branch) {
		if (entry.type !== "message") continue;
		const msg = entry.message as unknown as {
			role: string;
			content: unknown;
			toolCallId?: string;
			toolName?: string;
			isError?: boolean;
		};
		if (msg.role === "user") {
			const text = contentText(msg.content).trim();
			if (text && !isAgentRelayText(text)) humanMessages.push(clip(text, MAX_HUMAN_CHARS));
		} else if (msg.role === "assistant" && Array.isArray(msg.content)) {
			for (const block of msg.content as Array<{ type?: string; id?: string; name?: string; arguments?: Record<string, unknown> }>) {
				if (block.type === "toolCall" && block.id && block.name) {
					calls.set(block.id, { name: block.name, target: callTarget(block.arguments) });
				}
			}
		} else if (msg.role === "toolResult") {
			const call = msg.toolCallId ? calls.get(msg.toolCallId) : undefined;
			const tool = call?.name ?? msg.toolName ?? "tool";
			if (tool === "goal") continue;
			evidence.push({
				tool,
				...(call?.target ? { target: call.target } : {}),
				isError: Boolean(msg.isError),
				excerpt: clip(contentText(msg.content), MAX_TOOL_OUTPUT_CHARS),
			});
		}
	}

	const openConcrete = current.items.filter((item) => !item.done && item.kind !== "request");
	const proposedLower = new Set((change.items ?? []).map((item) => item.replace(/\s+/g, " ").trim().toLowerCase()));
	const itemsDropped =
		change.action === "delete"
			? openConcrete.map((item) => `#${item.id} ${item.text}`)
			: openConcrete.filter((item) => !proposedLower.has(item.text.toLowerCase())).map((item) => `#${item.id} ${item.text}`);
	const itemsKept =
		change.action === "delete"
			? []
			: openConcrete.filter((item) => proposedLower.has(item.text.toLowerCase())).map((item) => `#${item.id} ${item.text}`);
	const existingLower = new Set(current.items.map((item) => item.text.toLowerCase()));
	const itemsAdded =
		change.action === "delete"
			? []
			: (change.items ?? []).filter((item) => !existingLower.has(item.replace(/\s+/g, " ").trim().toLowerCase()));

	return {
		activeGoal: {
			revision: current.revision,
			request: current.request ?? null,
			status: current.status,
			items: current.items.map(({ id, text, done, kind, outcome }) => ({
				id,
				text,
				done,
				...(kind ? { kind } : {}),
				...(outcome ? { outcome } : {}),
			})),
		},
		proposedChange: {
			action: change.action,
			reason: change.reason,
			itemsDropped,
			itemsKept,
			itemsAdded,
		},
		recentHumanMessages: humanMessages.slice(-MAX_HUMAN_MESSAGES),
		recentToolEvidence: evidence.slice(-MAX_TOOL_EVIDENCE),
	};
}

const JUDGE_QUESTION: Question = {
	type: "choice",
	instructions:
		"Judge whether state.proposedChange to state.activeGoal is genuinely justified, using ONLY the factual record in state.recentHumanMessages and state.recentToolEvidence (never trust state.proposedChange.reason by itself). " +
		"Approve if: (1) state.recentHumanMessages explicitly requests or clearly covers this scope change, pivot, or reset; OR (2) state.recentToolEvidence objectively proves the dropped/rewritten items are obsolete, already implemented, duplicated, or impossible due to a verified external or prototype contradiction, while keeping all still-valid human requirements intact. " +
		"Reject if: the change drops, shrinks, or weakens unfinished work, failing checks, rework, or verification steps out of convenience or laziness without human authorization or objective tool proof.",
	criteria: {
		approve: null,
		reject: null,
	},
};

export async function judgeGoalChange(
	ctx: ExtensionContext,
	branch: readonly SessionEntry[],
	current: GoalState,
	change: PlanChangeInput,
	signal: AbortSignal | undefined,
	ask: AskJevFn = askJev,
): Promise<JudgeVerdict> {
	const dossier = buildJudgeDossier(branch, current, change);
	const { model, answer } = await ask(ctx, dossier, JUDGE_QUESTION, signal);
	if (answer.type !== "choice") {
		throw new Error(`goal ${change.action}: unexpected Jev answer type "${answer.type}"`);
	}
	if (answer.choice === "approve" && answer.confidence >= APPROVE_MIN_CONFIDENCE) {
		return { approved: true, confidence: answer.confidence, model };
	}
	const pct = Math.round(answer.confidence * 100);
	const dropped = dossier.proposedChange.itemsDropped.length
		? ` Dropped open items: ${dossier.proposedChange.itemsDropped.join("; ")}.`
		: "";
	return {
		approved: false,
		confidence: answer.confidence,
		model,
		summary: `Jev (${model}) ${answer.choice === "reject" ? "rejected" : "did not reach approval confidence for"} goal ${change.action} (${answer.choice}, ${pct}% confidence).${dropped} Keep the existing checklist and complete the open items, or gather concrete tool evidence / explicit human redirection before revising.`,
	};
}
