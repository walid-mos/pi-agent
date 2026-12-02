import { stripTerminalSequences } from "@earendil-works/pi-tui";
import { type Static, Type } from "typebox";

const InputOption = Type.Object({
	value: Type.Optional(Type.String({ minLength: 1, description: "Stable value returned to the model. Defaults to the label." })),
	label: Type.String({ minLength: 1 }),
	description: Type.Optional(Type.String()),
	recommended: Type.Optional(Type.Boolean()),
});

export const AskParams = Type.Object({
	questions: Type.Array(Type.Object({
		id: Type.String({ minLength: 1, description: "Unique, stable answer key." }),
		label: Type.Optional(Type.String({ minLength: 1, description: "Short tab label, such as Scope or Priority." })),
		prompt: Type.String({ minLength: 1 }),
		options: Type.Optional(Type.Array(InputOption, { description: "Omit for an open-ended question." })),
		multiSelect: Type.Optional(Type.Boolean({ description: "Allow choosing multiple options and adding a custom answer." })),
	}), { minItems: 1, maxItems: 5 }),
});

const Option = Type.Required(Type.Pick(InputOption, ["value", "label"]));
const Question = Type.Object({
	id: Type.String(),
	label: Type.String(),
	prompt: Type.String(),
	options: Type.Array(Type.Intersect([Option, Type.Pick(InputOption, ["description", "recommended"])])),
	multiSelect: Type.Boolean(),
});

const AnswerFields = {
	id: Type.String(),
	value: Type.String(),
	label: Type.String(),
	wasCustom: Type.Boolean(),
};

const Answer = Type.Union([
	Type.Object({ kind: Type.Literal("single"), ...AnswerFields, index: Type.Optional(Type.Integer()) }),
	Type.Object({
		kind: Type.Literal("multi"), ...AnswerFields,
		labels: Type.Array(Type.String()),
		optionValues: Type.Array(Type.String()),
		customText: Type.Optional(Type.String()),
	}),
]);

const Draft = Type.Object({
	id: Type.String(),
	text: Type.String(),
	selectedValues: Type.Array(Type.String()),
});

export const AskResult = Type.Object({
	questions: Type.Array(Question),
	answers: Type.Array(Answer),
	cancelled: Type.Boolean(),
	chat: Type.Optional(Type.Object({
		question: Question,
		initialState: Type.Object({
			answers: Type.Array(Answer),
			drafts: Type.Optional(Type.Record(Type.String(), Type.String())),
			pending: Type.Optional(Type.Array(Draft)),
		}),
	})),
});

export type Question = Static<typeof Question>;
export type Answer = Static<typeof Answer>;
export type Draft = Static<typeof Draft>;
export type AskResult = Static<typeof AskResult>;
export type InitialState = NonNullable<AskResult["chat"]>["initialState"];

// Keep model-provided text from injecting control sequences into the terminal.
export function terminalText(text: string): string {
	return stripTerminalSequences(text).replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g, "");
}

function requiredText(text: string, field: string): string {
	const normalized = terminalText(text).trim();
	if (!normalized) throw new Error(`${field} must not be blank`);
	return normalized;
}

export function normalizeQuestions(raw: Static<typeof AskParams>["questions"]): Question[] {
	const ids = new Set<string>();
	return raw.map((question, index) => {
		const id = requiredText(question.id, `Question ${index + 1} ID`);
		if (ids.has(id)) throw new Error(`Duplicate question ID ${id}`);
		ids.add(id);
		const values = new Set<string>();
		const options = (question.options ?? []).map((option, optionIndex) => {
			const label = requiredText(option.label, `Option ${optionIndex + 1} of ${id}`);
			const value = requiredText(option.value ?? label, `Option value of ${id}`);
			if (values.has(value)) throw new Error(`Duplicate option value ${value} in ${id}`);
			values.add(value);
			const description = option.description && terminalText(option.description).trim();
			return { value, label, ...(description ? { description } : {}), ...(option.recommended ? { recommended: true } : {}) };
		});
		return {
			id,
			label: requiredText(question.label ?? `Q${index + 1}`, "Question label"),
			prompt: requiredText(question.prompt, `Prompt of ${id}`),
			options,
			multiSelect: options.length > 0 && question.multiSelect === true,
		};
	});
}

export function formatAnswers(questions: Question[], answers: Answer[]): string {
	return JSON.stringify(Object.fromEntries(questions.flatMap((question) => {
		const answer = answers.find(({ id }) => id === question.id);
		if (!answer) return [];
		return [[question.id, answer.kind === "single"
			? answer.value
			: [...answer.optionValues, ...(answer.customText ? [answer.customText] : [])]]];
	})), null, 2);
}
