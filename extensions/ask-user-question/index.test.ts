// Tests of the ask-user-question extension: drives the registered tool and dialog through the same
// ExtensionAPI and TUI contract Pi provides.
//
// Run: node --test ~/.pi/agent/extensions/ask-user-question/index.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const AGENT_ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..");
const piVersion = readFileSync(join(AGENT_ROOT, "install/current-version"), "utf8").trim();
const piParent = pathToFileURL(join(AGENT_ROOT, "install/releases", piVersion, "index.js")).href;
const extensionsPrefix = pathToFileURL(join(AGENT_ROOT, "extensions")).href;

registerHooks({
	resolve(specifier, context, nextResolve) {
		const isBare =
			!specifier.startsWith(".") &&
			!specifier.startsWith("/") &&
			!specifier.startsWith("#") &&
			!specifier.startsWith("node:") &&
			!specifier.startsWith("file:");
		if (isBare && context.parentURL?.startsWith(extensionsPrefix)) {
			return nextResolve(specifier, { ...context, parentURL: piParent });
		}
		return nextResolve(specifier, context);
	},
});

const { default: askUserQuestion } = await import("./index.ts");

type RegisteredTool = {
	name: string;
	execute: (id: string, params: unknown, signal: AbortSignal | undefined, onUpdate: unknown, ctx: unknown) => Promise<ToolResult>;
	renderResult: (result: ToolResult, options: { expanded: boolean; isPartial: boolean }, theme: ThemeStub, meta: { isError: boolean }) => { render: (width: number) => string[] };
};

type ToolResult = {
	content: { type: string; text: string }[];
	details: Record<string, unknown>;
	terminate?: boolean;
};

type ThemeStub = {
	fg: (_color: string, text: string) => string;
	bold: (text: string) => string;
};

const plainTheme: ThemeStub = {
	fg: (_color, text) => text,
	bold: (text) => text,
};

const keysStub = {
	matches(data: string, action: string): boolean {
		if (action === "tui.select.confirm") return data === "\r" || data === "\n";
		if (action === "tui.select.cancel") return data === "\x1b";
		if (action === "tui.select.up") return data === "\x1b[A";
		if (action === "tui.select.down") return data === "\x1b[B";
		return false;
	},
};

const tuiStub = {
	requestRender() {},
	terminal: { columns: 100, rows: 40 },
};

function setup() {
	let tool: RegisteredTool | undefined;
	const followUps: string[] = [];
	const branch: unknown[] = [];

	askUserQuestion({
		registerTool(registered: RegisteredTool) {
			tool = registered;
		},
		sendUserMessage(message: string) {
			followUps.push(message);
		},
	} as never);

	assert.ok(tool, "extension registers ask_user_question");

	async function run(params: unknown, inputs: string[]): Promise<ToolResult> {
		const ctx = {
			mode: "tui",
			sessionManager: { getBranch: () => branch },
			ui: {
				custom<T>(factory: (tui: unknown, theme: unknown, keys: unknown, done: (value: T) => void) => { handleInput: (data: string) => void }) {
					return new Promise<T>((resolve) => {
						let finished = false;
						const component = factory(tuiStub, plainTheme, keysStub, (value) => {
							finished = true;
							resolve(value);
						});
						for (const input of inputs) {
							if (finished) break;
							component.handleInput(input);
						}
						assert.ok(finished, "dialog should finish after scripted inputs");
					});
				},
			},
		};
		const result = await tool!.execute("call", params, undefined, undefined, ctx);
		branch.push({
			type: "message",
			message: {
				role: "toolResult",
				toolName: tool!.name,
				isError: false,
				content: result.content,
				details: result.details,
			},
		});
		return result;
	}

	return { tool, run, followUps, branch };
}

const FOUR_QUESTIONS = {
	questions: [
		{
			id: "domain_tests",
			label: "Domain Tests",
			prompt: "How should we handle domain tests?",
			options: [
				{ value: "vitest", label: "Add Vitest tests", recommended: true },
				{ value: "skip", label: "Skip tests" },
			],
		},
		{
			id: "type_aware_lint",
			label: "Type-Aware Lint",
			prompt: "Enable type-aware lint?",
			options: [
				{ value: "enable", label: "Enable now", recommended: true },
				{ value: "defer", label: "Defer" },
			],
		},
		{
			id: "known_checks_scope",
			label: "New CI Checks",
			prompt: "What scope for new CI checks?",
			options: [
				{ value: "slots", label: "Slots only", recommended: true },
				{ value: "audit", label: "Audit too" },
			],
		},
		{
			id: "delivery",
			label: "Delivery",
			prompt: "How far should delivery go?",
			options: [
				{ value: "pr", label: "Open PR", recommended: true },
				{ value: "merge", label: "Open PR and merge" },
			],
		},
	],
};

test("pausing for discussion reports already-recorded answers to the model and transcript", async () => {
	const { tool, run } = setup();
	// Q1: pick option 1 ("vitest"); Q2: move to custom row ("3"), type custom answer + Enter; Q3: pause via Ctrl+G.
	const paused = await run(FOUR_QUESTIONS, ["1", "3", "global plan for harness and repos", "\r", "\x07"]);

	assert.equal(paused.terminate, true);
	const modelText = paused.content.map((part) => part.text).join("\n");
	assert.match(modelText, /"domain_tests":\s*"vitest"/);
	assert.match(modelText, /"type_aware_lint":\s*"global plan for harness and repos"/);

	const rendered = tool.renderResult(paused, { expanded: false, isPartial: false }, plainTheme, { isError: false }).render(100).join("\n");
	assert.match(rendered, /Paused for discussion/);
	assert.match(rendered, /Domain Tests/);
	assert.match(rendered, /Add Vitest tests/);
	assert.match(rendered, /Type-Aware Lint/);
	assert.match(rendered, /global plan for harness and repos/);
});

test("reopening after discussion restores saved answers even when the discussed question is removed or prompts change", async () => {
	const { run } = setup();
	// Pause after answering Q1 and Q2.
	await run(FOUR_QUESTIONS, ["1", "3", "global plan for harness and repos", "\r", "\x07"]);

	// Reopen with Q3 omitted (settled in chat) and Q4 prompt updated.
	// If Q1 and Q2 were restored, the dialog opens directly on Q4 ("delivery"), so "2" + "\r" (Review submit) submits all three.
	const remaining = {
		questions: [
			FOUR_QUESTIONS.questions[0],
			FOUR_QUESTIONS.questions[1],
			{
				...FOUR_QUESTIONS.questions[3],
				prompt: "Updated prompt after chat: how far should delivery go?",
			},
		],
	};
	const submitted = await run(remaining, ["2", "\r"]);

	const parsed = JSON.parse(submitted.content[0]!.text);
	assert.deepEqual(parsed, {
		domain_tests: "vitest",
		type_aware_lint: "global plan for harness and repos",
		delivery: "merge",
	});
});

test("reopening with revised options keeps compatible picks with updated labels and drops removed options", async () => {
	const { run } = setup();
	// Answer Q1 ("vitest") and Q2 ("defer"), then pause on Q3.
	await run(FOUR_QUESTIONS, ["1", "2", "\x07"]);

	// Reopen: Q1 moves "vitest" to position 2 with a new label; Q2 removes "defer".
	// Dialog must open on Q2 (unanswered), then selecting "1" ("enable_all") and confirming Review submits both.
	const revised = {
		questions: [
			{
				id: "domain_tests",
				label: "Domain Tests",
				prompt: "How should we handle domain tests?",
				options: [
					{ value: "skip", label: "Skip tests" },
					{ value: "vitest", label: "Use Vitest for domain modules" },
				],
			},
			{
				id: "type_aware_lint",
				label: "Type-Aware Lint",
				prompt: "Enable type-aware lint?",
				options: [
					{ value: "enable_all", label: "Enable everywhere", recommended: true },
				],
			},
		],
	};
	const submitted = await run(revised, ["1", "\r"]);

	const parsed = JSON.parse(submitted.content[0]!.text);
	assert.deepEqual(parsed, {
		domain_tests: "vitest",
		type_aware_lint: "enable_all",
	});
	const answers = submitted.details.answers as { id: string; label: string; index?: number }[];
	const restored = answers.find((a) => a.id === "domain_tests");
	assert.equal(restored?.label, "Use Vitest for domain modules");
	assert.equal(restored?.index, 2);
});

test("a submitted or cancelled questionnaire stops earlier paused answers from leaking into a later one", async () => {
	const { run } = setup();
	// Pause with Q1 answered, then cancel a follow-up questionnaire.
	await run(FOUR_QUESTIONS, ["1", "\x07"]);
	await run(FOUR_QUESTIONS, ["\x1b"]);

	// Start a new questionnaire reusing the same question IDs: Q1 must start unanswered (pick "2" on Q1, "1" on Q2, submit).
	const fresh = {
		questions: [FOUR_QUESTIONS.questions[0], FOUR_QUESTIONS.questions[1]],
	};
	const submitted = await run(fresh, ["2", "1", "\r"]);

	const parsed = JSON.parse(submitted.content[0]!.text);
	assert.deepEqual(parsed, {
		domain_tests: "skip",
		type_aware_lint: "enable",
	});
});
