import type { ExtensionContext, Theme } from "@earendil-works/pi-coding-agent";
import { Editor, Key, matchesKey, Text } from "@earendil-works/pi-tui";
import { type Answer, type AskResult, type Draft, type InitialState, type Question, terminalText } from "./questionnaire.ts";

export function showQuestionnaire(ctx: ExtensionContext, questions: Question[], initial: InitialState | undefined, signal: AbortSignal | undefined) {
	signal?.throwIfAborted();
	let abort: (() => void) | undefined;
	return ctx.ui.custom<AskResult>((tui, theme, keys, done) => {
		const answers = new Map(initial?.answers.map((answer) => [answer.id, answer]));
		const drafts = new Map(initial?.pending?.map((draft) => [draft.id, draft]));
		const firstUnanswered = questions.findIndex(({ id }) => !answers.has(id));
		let tab = firstUnanswered === -1 ? questions.length : firstUnanswered;
		let cursor = 0;
		let focused = false;
		// Cursor positions: the option list from 0, the free-text row after it, the discuss
		// row after that, and EDITOR_ROW for a question without options, where the editor is
		// always the entry point. Landing on the free-text row focuses the editor directly,
		// as the archived questionnaire did, so Enter submits instead of switching modes.
		const EDITOR_ROW = -1;
		const discussRow = (question: Question) => question.options.length === 0 ? 0 : question.options.length + 1;
		const editing = (question: Question | undefined = questions[tab]) =>
			question !== undefined && (question.options.length === 0 ? cursor === EDITOR_ROW : cursor === question.options.length);
		let selected = new Set<string>();
		const editor = new Editor(tui, {
			borderColor: (text) => theme.fg("accent", text),
			selectList: {
				selectedPrefix: (text) => theme.fg("accent", text),
				selectedText: (text) => theme.fg("accent", text),
				description: (text) => theme.fg("muted", text),
				scrollInfo: (text) => theme.fg("dim", text),
				noMatch: (text) => theme.fg("warning", text),
			},
		});
		const refresh = () => {
			editor.focused = focused && editing();
			tui.requestRender();
		};
		const saveDraft = (question: Question) => drafts.set(question.id, {
			id: question.id, text: editor.getExpandedText(), selectedValues: [...selected],
		});
		const enterTab = (next: number) => {
			const previous = questions[tab];
			if (previous) saveDraft(previous);
			tab = next;
			const question = questions[tab];
			const draft = question && drafts.get(question.id);
			const answer = question && answers.get(question.id);
			const custom = answer?.kind === "multi" ? answer.customText : answer?.wasCustom ? answer.value : undefined;
			const legacyDraft = question && Object.hasOwn(initial?.drafts ?? {}, question.id) ? initial?.drafts?.[question.id] : undefined;
			editor.setText(terminalText(draft?.text ?? legacyDraft ?? custom ?? ""));
			selected = new Set(draft?.selectedValues ?? (answer?.kind === "multi" ? answer.optionValues : []));
			const preferred = question?.options.findIndex((option) => answer?.kind === "single" && !answer.wasCustom
				? option.value === answer.value : option.recommended) ?? -1;
			if (question && question.options.length === 0) cursor = EDITOR_ROW;
			else cursor = Math.max(0, preferred);
			refresh();
		};
		const collected = () => questions.flatMap(({ id }) => {
			const answer = answers.get(id);
			return answer ? [answer] : [];
		});
		const cancel = () => done({ questions, answers: [], cancelled: true });
		const requestChat = (question: Question) => {
			saveDraft(question);
			done({ questions, answers: [], cancelled: false, chat: { question, initialState: { answers: collected(), pending: [...drafts.values()] } } });
		};
		const save = (answer: Answer) => {
			answers.set(answer.id, answer);
			if (questions.length === 1) done({ questions, answers: [answer], cancelled: false });
			else enterTab(tab + 1);
		};
		const choose = (question: Question, index: number) => {
			const option = question.options[index];
			if (index === question.options.length) {
				cursor = index;
				return;
			}
			if (!option) return;
			if (question.multiSelect) {
				if (selected.has(option.value)) selected.delete(option.value);
				else selected.add(option.value);
				answers.delete(question.id);
				cursor = index;
				return;
			}
			editor.setText("");
			save({ kind: "single", id: question.id, value: option.value, label: option.label, wasCustom: false, index: index + 1 });
		};
		const commit = (question: Question, input = editor.getExpandedText()) => {
			const text = terminalText(input).trim();
			if (!question.multiSelect) {
				if (text || !question.options.length) {
					const value = text || "(no response)";
					save({ kind: "single", id: question.id, label: value, value, wasCustom: true });
				}
				return;
			}
			const picked = question.options.filter((option) => selected.has(option.value));
			if (picked.length === 0 && !text) return;
			const labels = [...picked.map((option) => option.label), ...(text ? [text] : [])];
			const optionValues = picked.map((option) => option.value);
			save({
				kind: "multi", id: question.id, labels, optionValues, label: labels.join(", "),
				value: [...optionValues, ...(text ? [text] : [])].join(","), wasCustom: picked.length === 0,
				...(text ? { customText: text } : {}),
			});
		};
		// The initial tab has no editor contents to save.
		const initialTab = tab;
		tab = questions.length;
		enterTab(initialTab);
		editor.onSubmit = (input) => {
			const question = questions[tab];
			editor.setText(input);
			if (question) commit(question, input);
		};
		abort = cancel;
		signal?.addEventListener("abort", abort, { once: true });

		return {
			get focused() { return focused; },
			set focused(value: boolean) { focused = value; editor.focused = value && editing(); },
			invalidate() { editor.invalidate(); },
			render(width: number) {
				const question = questions[tab];
				const tabs = questions.length > 1 ? questions.map(({ id, label }, index) => {
					const text = ` ${answers.has(id) ? "✓ " : ""}${terminalText(label)} `;
					return index === tab ? theme.bg("selectedBg", text) : theme.fg("muted", text);
				}).concat(tab === questions.length ? theme.bg("selectedBg", " Review ") : theme.fg("muted", " Review ")) : [];
				const body = question ? [
					theme.bold(terminalText(question.prompt)), "",
					...question.options.flatMap((option, index) => {
						const marker = question.multiSelect ? (selected.has(option.value) ? "[x] " : "[ ] ") : "";
						const suffix = option.recommended ? theme.fg("success", "  Recommended") : "";
						return [optionLine(theme, cursor === index, `${marker}${index + 1}. ${terminalText(option.label)}${suffix}`),
							...(option.description ? [theme.fg("muted", `    ${terminalText(option.description)}`)] : [])];
					}),
					...(question.options.length ? [optionLine(theme, cursor === question.options.length, "Write your own answer")] : []),
					[optionLine(theme, cursor === discussRow(question), `Discuss before answering${theme.fg("dim", "  ·  enter or ctrl+g")}`)],
				] : questions.map(({ id, label }) => `${theme.bold(terminalText(label))}  ${terminalText(answers.get(id)?.label ?? "Unanswered")}`);
				const help = !question
					? answers.size === questions.length ? "Enter submit · Esc cancel" : "Answer every question before submitting · Esc cancel"
					: editing()
						? `Enter confirm · Esc ${question.options.length ? "back" : "cancel"}`
						: `${question.multiSelect ? "Space toggle · Enter confirm" : "↑↓ move · Enter select"} · Esc cancel · Ctrl+G discuss`;
				const header = new Text([theme.fg("accent", theme.bold("Ask User Question")), ...(tabs.length ? [tabs.join(" "), ""] : []), ...body].join("\n"), 0, 0).render(width);
				const footer = new Text(theme.fg("dim", `${questions.length > 1 ? "Tab/Shift+Tab navigate · " : ""}${help}`), 0, 0).render(width);
				return [...header, ...(editing() ? editor.render(width) : []), "", ...footer];
			},
			handleInput(data: string) {
				const question = questions[tab];
				const confirm = keys.matches(data, "tui.select.confirm");
				if (keys.matches(data, "tui.select.cancel")) {
					if (question && editing(question) && question.options.length) {
						saveDraft(question);
						cursor = Math.max(0, question.options.length - 1);
					} else cancel();
				} else if (question && matchesKey(data, Key.ctrl("g"))) {
					requestChat(question);
				} else if (questions.length > 1 && (matchesKey(data, Key.tab) || matchesKey(data, Key.shift("tab")))) {
					const count = questions.length + 1;
					enterTab((tab + count + (matchesKey(data, Key.tab) ? 1 : -1)) % count);
				} else if (!question) {
					if (confirm && answers.size === questions.length) done({ questions, answers: collected(), cancelled: false });
				} else if (editing(question)) {
					// Leave the editor from its first or last row, as the archived input controller did.
					const at = editor.getCursor();
					if (matchesKey(data, Key.up) && question.options.length && at.line === 0) cursor = Math.max(0, question.options.length - 1);
					else if (matchesKey(data, Key.down) && at.line >= editor.getLines().length - 1) cursor = discussRow(question);
					else {
						const before = editor.getExpandedText().trim();
						editor.handleInput(data);
						if (questions[tab] === question && editor.getExpandedText().trim() !== before) answers.delete(question.id);
					}
				} else if (keys.matches(data, "tui.select.up")) {
					cursor = cursor === 0 && question.options.length === 0 ? EDITOR_ROW : Math.max(0, cursor - 1);
				} else if (keys.matches(data, "tui.select.down")) {
					cursor = Math.min(discussRow(question), cursor + 1);
				} else if (/^[1-9]$/.test(data)) {
					choose(question, Number(data) - 1);
				} else if (question.multiSelect && matchesKey(data, Key.space) && cursor < question.options.length) {
					choose(question, cursor);
				} else if (confirm) {
					if (cursor === discussRow(question)) requestChat(question);
					else if (question.multiSelect && cursor < question.options.length) commit(question);
					else choose(question, cursor);
				}
				refresh();
			},
		};
	}, { blocked: { kind: "question", message: "Waiting for questionnaire answers" } }).finally(() => {
		if (abort) signal?.removeEventListener("abort", abort);
	});
}

function optionLine(theme: Theme, active: boolean, text: string): string {
	return active ? theme.fg("accent", `› ${text}`) : `  ${text}`;
}
