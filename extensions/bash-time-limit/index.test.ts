// Tests of the bash-time-limit extension, driven through the handlers it registers as Pi drives it.
//
// Run: node --test ~/.pi/agent/extensions/bash-time-limit/

import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import extension from "./index.ts";

type Handler = (event: unknown, ctx?: unknown) => unknown;

let handlers: Record<string, Handler>;

beforeEach(() => {
	handlers = {};
	extension({ on: (name: string, handler: Handler) => void (handlers[name] = handler) } as never);
});

function callBash(timeout?: number) {
	assert.ok(handlers.tool_call, "the extension handles tool_call");
	const input: { command: string; timeout?: number } = timeout === undefined ? { command: "echo ok" } : { command: "echo ok", timeout };
	const event = { type: "tool_call", toolCallId: "call-1", toolName: "bash", input };
	const result = handlers.tool_call(event);
	return { input, result };
}

test("raises a short agent-chosen bash timeout to the 300-second limit", () => {
	for (const shortTimeout of [8, 25, 60, 120, 299]) {
		const { input, result } = callBash(shortTimeout);
		assert.equal(result, undefined);
		assert.equal(input.timeout, 300, `timeout=${shortTimeout} must be raised to 300`);
	}
});

test("sets the 300-second limit when bash timeout is omitted", () => {
	const { input, result } = callBash(undefined);
	assert.equal(result, undefined);
	assert.equal(input.timeout, 300);
});

test("keeps an exact 300-second bash timeout allowed", () => {
	const { input, result } = callBash(300);
	assert.equal(result, undefined);
	assert.equal(input.timeout, 300);
});

test("blocks a bash timeout above 300 seconds and points to background execution", () => {
	const { result } = callBash(301) as { result: { block?: boolean; reason?: string } | undefined };
	assert.equal(result?.block, true);
	assert.match(result?.reason ?? "", /300/);
	assert.match(result?.reason ?? "", /hc run --bg/);
});

test("leaves non-bash tool calls untouched", () => {
	const input = { path: "README.md", timeout: 10 };
	const result = handlers.tool_call({ type: "tool_call", toolCallId: "call-2", toolName: "read", input });
	assert.equal(result, undefined);
	assert.equal(input.timeout, 10);
});

test("tells the agent in bash tool guidelines that foreground bash already has a 300-second limit", () => {
	assert.ok(handlers.before_agent_start, "the extension handles before_agent_start");
	const options = { toolGuidelines: { bash: ["Existing rule"] } };
	handlers.before_agent_start({ type: "before_agent_start", systemPromptOptions: options });
	handlers.before_agent_start({ type: "before_agent_start", systemPromptOptions: options });

	const bashRules = options.toolGuidelines.bash;
	assert.equal(bashRules.length, 2, "guideline is added once without duplicating on subsequent turns");
	assert.match(bashRules[1], /300/);
	assert.match(bashRules[1], /hc run --bg/);
});
