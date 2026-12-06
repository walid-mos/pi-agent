import type { Theme, ToolDefinition } from "@earendil-works/pi-coding-agent";
import { Text } from "@earendil-works/pi-tui";
import { Value } from "typebox/value";
import { type Answer, AskParams, AskResult, type Question, terminalText } from "./questionnaire.ts";

function answerLines(
	questions: Question[],
	answers: Answer[],
	expanded: boolean,
	theme: Theme,
	includeUnansweredPrompts = false,
): string[] {
	// Labels in one column, answers in the next, the way look's tool frames show them.
	const labelWidth = Math.max(0, ...questions.map((question) => terminalText(question.label).length));
	return questions.flatMap((question) => {
		const answer = answers.find(({ id }) => id === question.id);
		if (!answer) {
			return expanded && includeUnansweredPrompts ? [theme.fg("muted", terminalText(question.prompt)), ""] : [];
		}
		const summary = `${theme.fg("muted", terminalText(question.label).padEnd(labelWidth))}  ${theme.fg("text", terminalText(answer.label))}`;
		return expanded ? [theme.fg("muted", terminalText(question.prompt)), summary, ""] : [summary];
	});
}

export const renderQuestionnaire: Pick<ToolDefinition<typeof AskParams, AskResult>, "renderCall" | "renderResult"> = {
	renderCall(args, theme) {
		const labels = Array.isArray(args.questions) ? args.questions.flatMap((question) => {
			const label = question?.label ?? question?.id;
			return typeof label === "string" && label ? [terminalText(label)] : [];
		}) : [];
		return new Text([theme.fg("toolTitle", theme.bold("Ask User Question")), ...labels].join("  ·  "), 0, 0);
	},
	renderResult(result, { expanded, isPartial }, theme, { isError }) {
		if (isPartial) return new Text("", 0, 0);
		const details = result.details;
		if (isError || !Value.Check(AskResult, details)) {
			return new Text(result.content.flatMap((part) => part.type === "text" ? [terminalText(part.text)] : []).join("\n"), 0, 0);
		}
		const questions = details.questions;
		if (details.cancelled) {
			const prompts = expanded ? questions.map(({ prompt }) => terminalText(prompt)) : [];
			return new Text([theme.fg("warning", "Cancelled"), ...prompts].join("\n"), 0, 0);
		}
		if (details.chat) {
			const lines = answerLines(questions, details.chat.initialState.answers, expanded, theme, true);
			return new Text([theme.fg("warning", "Paused for discussion"), ...lines].join("\n").trimEnd(), 0, 0);
		}
		const lines = answerLines(questions, details.answers, expanded, theme);
		return new Text(lines.join("\n").trimEnd(), 0, 0);
	},
};
