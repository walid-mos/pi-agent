import type { ExtensionContext, Theme } from "@earendil-works/pi-coding-agent";
import { Editor, Key, matchesKey, visibleWidth, wrapTextWithAnsi } from "@earendil-works/pi-tui";
import { framed, frameBottom, frameTop, rule } from "../look/style.ts";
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
			if (previous) {
				saveDraft(previous);
				// Leaving a question keeps what was typed or ticked on it as its answer, not only as a draft.
				const answer = answerOf(previous);
				if (answer) answers.set(answer.id, answer);
			}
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
		/** The answer typed or ticked on a question, if any: `submitted` also answers an empty open question. */
		function answerOf(question: Question, input = editor.getExpandedText(), submitted = false): Answer | undefined {
			const text = terminalText(input).trim();
			if (!question.multiSelect) {
				if (!text && !(submitted && !question.options.length)) return undefined;
				const value = text || "(no response)";
				return { kind: "single", id: question.id, label: value, value, wasCustom: true };
			}
			const picked = question.options.filter((option) => selected.has(option.value));
			if (picked.length === 0 && !text) return undefined;
			const labels = [...picked.map((option) => option.label), ...(text ? [text] : [])];
			const optionValues = picked.map((option) => option.value);
			return {
				kind: "multi", id: question.id, labels, optionValues, label: labels.join(", "),
				value: [...optionValues, ...(text ? [text] : [])].join(","), wasCustom: picked.length === 0,
				...(text ? { customText: text } : {}),
			};
		}
		const commit = (question: Question, input?: string) => {
			const answer = answerOf(question, input, true);
			if (answer) save(answer);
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

		/**
		 * The free answer, the option after the last one, typed in place as the archived questionnaire did: its number,
		 * then what is typed (or a placeholder) on the row itself, without the editor's border.
		 */
		const writeRows = (question: Question, width: number): string[] => {
			const typed = editor.getExpandedText().trim();
			const tick = question.multiSelect ? (typed ? "[x] " : "[ ] ") : "";
			const prefix = `${tick}${question.options.length ? `${question.options.length + 1}. ` : ""}`;
			if (!editing(question)) {
				const shown = typed ? terminalText(typed).replace(/\s+/g, " ") : theme.fg("muted", "Write your own answer");
				return [`  ${prefix}${shown}`];
			}
			const lead = theme.fg("accent", `› ${prefix}`);
			const indent = 2 + visibleWidth(prefix);
			const lines = editor.render(Math.max(MIN_EDITOR_WIDTH, width - indent)).slice(1, -1).map((line) => line.replace(/ +$/, ""));
			if (!typed) return [`${lead}${lines[0] ?? ""}${theme.fg("dim", "Write your answer…")}`];
			return lines.map((line, index) => `${index ? " ".repeat(indent) : lead}${line}`);
		};

		return {
			get focused() { return focused; },
			set focused(value: boolean) { focused = value; editor.focused = value && editing(); },
			invalidate() { editor.invalidate(); },
			render(width: number) {
				const question = questions[tab];
				// One column of margin on each side, as look's other frames keep.
				const outer = Math.max(5, width - 2);
				const inner = outer - 4;
				const border = (text: string) => theme.fg("borderAccent", text);
				const tabs = questions.length > 1 ? [...questions.map(({ id, label }, index) => {
					const name = terminalText(label);
					if (index === tab) return theme.fg("accent", theme.bold(`● ${name}`));
					return answers.has(id) ? theme.fg("success", `✓ ${name}`) : theme.fg("muted", `○ ${name}`);
				}), tab === questions.length ? theme.fg("accent", theme.bold("● Review")) : theme.fg("muted", "○ Review")].join("   ") : undefined;
				const body = question ? [
					theme.bold(terminalText(question.prompt)), "",
					...question.options.flatMap((option, index) => {
						const marker = question.multiSelect ? (selected.has(option.value) ? "[x] " : "[ ] ") : "";
						const suffix = option.recommended ? theme.fg("success", "  recommended") : "";
						return [optionLine(theme, cursor === index, `${marker}${index + 1}. ${terminalText(option.label)}${suffix}`),
							...(option.description ? [theme.fg("muted", `     ${terminalText(option.description)}`)] : [])];
					}),
				] : questions.map(({ id, label }) => `${theme.bold(terminalText(label))}  ${terminalText(answers.get(id)?.label ?? "Unanswered")}`);
				// Discussing is not an answer: it sits below a rule, apart from the choices.
				const discuss = question ? [rule(theme, inner), optionLine(theme, cursor === discussRow(question),
					`${theme.fg("mdHeading", "↗")} Not sure yet? Discuss it in chat first${theme.fg("dim", "  · pauses the questionnaire, keeps your answers")}`)] : [];
				const help = !question
					? answers.size === questions.length ? "enter submit · esc cancel" : "enter go to unanswered · esc cancel"
					: editing()
						? `enter confirm · esc ${question.options.length ? "back" : "cancel"}`
						: `${question.multiSelect ? "space toggle · enter confirm" : "↑↓ move · enter choose"}${questions.length > 1 ? " · tab next" : ""} · esc cancel`;
				const title = question ? (questions.length > 1 ? `question ${tab + 1} of ${questions.length}` : "question") : "review";
				const rows = [...(tabs ? [tabs, ""] : []), ...body].flatMap((line) => line ? wrapTextWithAnsi(line, inner) : [""]);
				const typedRows = question ? writeRows(question, inner) : [];
				const discussRows = discuss.flatMap((line) => wrapTextWithAnsi(line, inner));
				return [
					frameTop(theme.fg("accent", title), outer, border),
					...[...rows, ...typedRows, ...(discussRows.length ? ["", ...discussRows] : [])].map((line) => framed(line, inner, border)),
					frameBottom("", theme.fg("muted", help), outer, border),
				].map((line) => ` ${line}`);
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
					const unanswered = questions.findIndex(({ id }) => !answers.has(id));
					if (confirm && unanswered === -1) done({ questions, answers: collected(), cancelled: false });
					else if (confirm) enterTab(unanswered);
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

/** Pi's editor needs room for a wide character and its cursor cell. */
const MIN_EDITOR_WIDTH = 3;

function optionLine(theme: Theme, active: boolean, text: string): string {
	return active ? theme.fg("accent", `› ${text}`) : `  ${text}`;
}
