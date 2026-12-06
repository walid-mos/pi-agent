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

function reconcileAnswer(question: Question, answer: Answer): Answer | undefined {
	if (!question.multiSelect) {
		if (answer.kind !== "single") return undefined;
		if (answer.wasCustom) return answer;
		const optionIndex = question.options.findIndex((option) => option.value === answer.value);
		const option = optionIndex === -1 ? undefined : question.options[optionIndex];
		if (!option) return undefined;
		return { kind: "single", id: question.id, value: option.value, label: option.label, wasCustom: false, index: optionIndex + 1 };
	}
	if (answer.kind !== "multi") return undefined;
	const picked = question.options.filter((option) => answer.optionValues.includes(option.value));
	const customText = answer.customText?.trim() || undefined;
	if (picked.length === 0 && !customText) return undefined;
	const labels = [...picked.map((option) => option.label), ...(customText ? [customText] : [])];
	const optionValues = picked.map((option) => option.value);
	return {
		kind: "multi",
		id: question.id,
		labels,
		optionValues,
		label: labels.join(", "),
		value: [...optionValues, ...(customText ? [customText] : [])].join(","),
		wasCustom: picked.length === 0,
		...(customText ? { customText } : {}),
	};
}

/** Keeps paused answers and drafts whose question IDs and selected options still apply on reopen. */
export function reconcileInitialState(questions: Question[], previous: InitialState): InitialState | undefined {
	const byId = new Map(questions.map((question) => [question.id, question]));
	const answers = previous.answers.flatMap((answer) => {
		const question = byId.get(answer.id);
		if (!question) return [];
		const reconciled = reconcileAnswer(question, answer);
		return reconciled ? [reconciled] : [];
	});
	const pending = (previous.pending ?? []).flatMap((draft) => {
		const question = byId.get(draft.id);
		if (!question) return [];
		const validValues = new Set(question.options.map((option) => option.value));
		const selectedValues = question.multiSelect ? draft.selectedValues.filter((value) => validValues.has(value)) : [];
		return draft.text || selectedValues.length > 0 ? [{ id: draft.id, text: draft.text, selectedValues }] : [];
	});
	const drafts = previous.drafts
		? Object.fromEntries(Object.entries(previous.drafts).filter(([id]) => byId.has(id)))
		: undefined;
	const hasDrafts = drafts !== undefined && Object.keys(drafts).length > 0;
	if (answers.length === 0 && pending.length === 0 && !hasDrafts) return undefined;
	return { answers, ...(pending.length > 0 ? { pending } : {}), ...(hasDrafts ? { drafts } : {}) };
}
