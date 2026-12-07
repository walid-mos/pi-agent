/**
 * End to end: a click on a call inside a frame expands that call, not the frame's first one. Pi expands the row that
 * is clicked, and a whole frame is drawn by the row of its first call, so every click used to open the first call.
 *
 * Runs the real `pi` on the pi-config skill's fake session and clicks with real mouse input, through
 * `capture-screen.sh` (which needs what that script's help lists). Slow: one Pi session for every case.
 * Run: node --test extensions/look/index.test.ts
 */

import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const CAPTURE = fileURLToPath(new URL("../../skills/pi-config/scripts/capture-screen.sh", import.meta.url));
const EXTENSION = fileURLToPath(new URL("./index.ts", import.meta.url));
/** Tall enough for the fake session to stay on screen with every output open. */
const ROWS = "200";

/** What each call of the fake session shows once expanded. */
const OUTPUT = {
	read: 'import { createUser } from "./db";',
	grep: "│   no matches",
	failedTest: "AssertionError: expected 422 to be 201",
	write: "export interface SignupInput {",
};

/** The clicks, in order, each followed by a screenshot named after it, and the outputs open after it. */
const CASES: { name: string; step: string; open: (keyof typeof OUTPUT)[] }[] = [
	{ name: "second call", step: "click:rg -n 'validat'", open: ["grep"] },
	{ name: "second call again", step: "click:rg -n 'validat'", open: [] },
	{ name: "first call", step: "click:read  src/signup.ts", open: ["read"] },
	{ name: "title opens the frame", step: "click:2 steps", open: ["read", "grep"] },
	{ name: "title again closes it", step: "click:2 steps", open: [] },
	{ name: "failed call in another frame", step: "click:npm test", open: ["failedTest"] },
	{ name: "first call of that frame", step: "click:write src/validation", open: ["failedTest", "write"] },
	{ name: "ctrl+o still opens all", step: "key:ctrl+o", open: ["read", "grep", "failedTest", "write"] },
	{ name: "ctrl+o again closes all, clicked ones too", step: "key:ctrl+o", open: [] },
];

test("a click in a frame expands the call clicked", { timeout: 600_000 }, async () => {
	const dir = await mkdtemp(join(tmpdir(), "look-click-"));
	const steps = CASES.flatMap((item, index) => ["--step", item.step, "--step", `shot:${join(dir, `${index}.png`)}`]);
	await promisify(execFile)(CAPTURE, ["--rows", ROWS, "--out", join(dir, "end.png"), ...steps,
		"--", "--no-extensions", "-e", EXTENSION], { timeout: 540_000 });
	for (const [index, item] of CASES.entries()) {
		const screen = await readFile(join(dir, `${index}.txt`), "utf8");
		const open = (Object.keys(OUTPUT) as (keyof typeof OUTPUT)[]).filter((key) => screen.includes(OUTPUT[key]));
		assert.deepEqual(open.sort(), [...item.open].sort(), `after "${item.name}" (${join(dir, `${index}.txt`)})`);
	}
});
