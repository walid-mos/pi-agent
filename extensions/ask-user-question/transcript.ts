import type { ToolDefinition } from "@earendil-works/pi-coding-agent";
import { Text } from "@earendil-works/pi-tui";
import { Value } from "typebox/value";
import { AskParams, AskResult, terminalText } from "./questionnaire.ts";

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
		if (details.cancelled || details.chat) {
			const status = details.cancelled ? "Cancelled" : "Paused for discussion";
			const prompts = expanded ? questions.map(({ prompt }) => terminalText(prompt)) : [];
			return new Text([theme.fg("warning", status), ...prompts].join("\n"), 0, 0);
		}
		// Labels in one column, answers in the next, the way look's tool frames show them.
		const labelWidth = Math.max(0, ...questions.map((question) => terminalText(question.label).length));
		const lines = questions.flatMap((question) => {
			const answer = details.answers.find(({ id }) => id === question.id);
			if (!answer) return [];
			const summary = `${theme.fg("muted", terminalText(question.label).padEnd(labelWidth))}  ${theme.fg("text", terminalText(answer.label))}`;
			return expanded ? [theme.fg("muted", terminalText(question.prompt)), summary, ""] : [summary];
		});
		return new Text(lines.join("\n").trimEnd(), 0, 0);
	},
};
