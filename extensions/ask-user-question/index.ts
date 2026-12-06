import { defineTool, type ExtensionAPI, type ExtensionContext } from "@earendil-works/pi-coding-agent";
import { Value } from "typebox/value";
import { showQuestionnaire } from "./dialog.ts";
import { AskParams, AskResult, formatAnswers, normalizeQuestions, type Question, reconcileInitialState } from "./questionnaire.ts";
import { renderQuestionnaire } from "./transcript.ts";

const NAME = "ask_user_question";

function resumeState(ctx: ExtensionContext, questions: Question[]) {
	// Only the most recent questionnaire can resume: a submitted or cancelled one ends any earlier pause.
	for (const entry of ctx.sessionManager.getBranch().toReversed()) {
		if (entry.type !== "message" || entry.message.role !== "toolResult") continue;
		const { toolName, isError, details } = entry.message;
		if (toolName !== NAME || isError || !Value.Check(AskResult, details)) continue;
		return details.chat ? reconcileInitialState(questions, details.chat.initialState) : undefined;
	}
	return undefined;
}

export default function askUserQuestion(pi: ExtensionAPI): void {
	pi.registerTool(defineTool<typeof AskParams, AskResult>({
		name: NAME,
		label: "Ask User Question",
		description: "Ask the user for decisions that require their input. Group all known decisions into one questionnaire. Provide a recommendation when you have one. Omit options for open-ended questions. Answers are returned by question ID. For multiSelect questions the answer is an array of selected values and any custom text. Cancellation and discussion do not authorize any action.",
		promptSnippet: "Ask the user for consequential decisions using an interactive questionnaire",
		promptGuidelines: ["Use ask_user_question in its own tool call when a consequential choice requires the user. Resolve low-risk reversible choices using context and established conventions. When the user pauses to discuss a question, already-recorded answers are preserved; reopen the questionnaire with the same IDs only when they say they are ready."],
		parameters: AskParams,
		executionMode: "sequential",
		async execute(_id, params, signal, _onUpdate, ctx) {
			if (ctx.mode !== "tui") throw new Error("Ask User Question requires the interactive Pi terminal.");
			const questions = normalizeQuestions(params.questions);
			const details = await showQuestionnaire(ctx, questions, resumeState(ctx, questions), signal);
			signal?.throwIfAborted();
			if (details.chat) {
				const { label, prompt } = details.chat.question;
				const saved = details.chat.initialState.answers;
				const recorded = saved.length > 0 ? `\nAlready recorded answers:\n${formatAnswers(questions, saved)}` : "";
				pi.sendUserMessage(
					`The user paused the questionnaire to discuss ${label}: ${prompt}${recorded}\nExplain the trade-offs in chat. Wait until the user says they are ready before reopening the questionnaire (reuse the same question IDs to keep recorded answers intact).`,
					{ deliverAs: "followUp" },
				);
				const text = saved.length > 0
					? `The user paused the questionnaire for discussion. Already recorded answers:\n${formatAnswers(questions, saved)}`
					: "The user paused the questionnaire for discussion.";
				return { content: [{ type: "text", text }], details, terminate: true };
			}
			const text = details.cancelled ? "The user cancelled the questionnaire. No answers were submitted." : formatAnswers(questions, details.answers);
			return { content: [{ type: "text", text }], details };
		},
		...renderQuestionnaire,
	}));
}
