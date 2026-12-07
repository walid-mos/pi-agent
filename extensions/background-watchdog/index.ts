/**
 * background-watchdog — kills a background program of this session once Jev judges it stuck.
 *
 * A program an agent starts in the background (`hc run --bg`) has no time limit: one waiting for something that never
 * comes (input nobody sends, a lock nobody frees) holds its terminal, and the agent waiting for its end, for hours.
 * Every 15 minutes the extension looks at the plain programs the terminal running this Pi started. A program that has
 * run for 45 minutes and whose output has not changed since the previous look goes to Jev, with its command, its last
 * output and the CPU time it used since that look. When Jev judges it stuck, the extension kills it and tells the
 * agent why; its output stays readable with `hc read`.
 *
 * Left out: agents, which report their own state to hc; programs on other machines, whose processes are not on this
 * one; and every Pi that does not run in an hc terminal, since it starts no program through hc.
 */

import { execFile } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { type Static, type TSchema, Type } from "typebox";
import { Value } from "typebox/value";
import { askJev } from "../decide/jev.ts";

// The user's rule: a background program is judged once it has run for 45 minutes.
const JUDGED_AFTER_MS = 45 * 60_000;
// Time between two looks. Output unchanged over one of them is what sends a program to Jev.
const INTERVAL_MS = 15 * 60_000;
// Lines of output Jev reads: enough to show what the program was doing.
const OUTPUT_LINES = 40;
// The `decide` tool's reading of a yes/no answer: 0.7 or more is yes.
const STUCK_FROM = 0.7;
// hc and ps answer in milliseconds; past this they are not answering.
const COMMAND_TIMEOUT_MS = 10_000;

/** What `hc ls` and `hc get` print, reduced to the fields used here. */
const Listed = Type.Object({ terminals: Type.Array(Type.Object({ address: Type.String() })) });
const Terminal = Type.Object({
	address: Type.String(),
	name: Type.Union([Type.String(), Type.Null()]),
	argv: Type.Array(Type.String()),
	cwd: Type.String(),
	created_ms: Type.Number(),
	parent: Type.Union([Type.String(), Type.Null()]),
	pid: Type.Number(),
	// null for a plain program; an agent reports its state.
	status: Type.Union([Type.Null(), Type.Object({ state: Type.String() })]),
});
type Terminal = Static<typeof Terminal>;

/** One look at a program: its output and the CPU time its processes had used. */
type Look = { output: string; cpuSeconds: number };

function run(file: string, args: string[]): Promise<string> {
	return new Promise((resolveOutput, reject) => {
		execFile(file, args, { timeout: COMMAND_TIMEOUT_MS, maxBuffer: 16 * 1024 * 1024 }, (error, stdout, stderr) => {
			if (error) reject(new Error(`${file} ${args.join(" ")}: ${stderr.trim() || error.message}`));
			else resolveOutput(stdout);
		});
	});
}

function parse<T extends TSchema>(schema: T, text: string, what: string): Static<T> {
	const value: unknown = JSON.parse(text);
	if (Value.Check(schema, value)) return value;
	const [error] = Value.Errors(schema, value);
	throw new Error(`${what}: unexpected output (${error?.instancePath} ${error?.message})`);
}

/** The live plain programs on this machine whose parent is `self`. */
async function programsOf(self: string): Promise<Terminal[]> {
	const { terminals } = parse(Listed, await run("hc", ["ls", "--json"]), "hc ls");
	const programs: Terminal[] = [];
	for (const { address } of terminals) {
		if (address.includes("/")) continue; // on another machine
		const terminal = parse(Terminal, await run("hc", ["get", address]), `hc get ${address}`);
		if (terminal.parent === self && terminal.status === null) programs.push(terminal);
	}
	return programs;
}

/** `ps` time, `[[dd-]hh:]mm:ss[.ss]`, in seconds. */
function seconds(time: string): number {
	const match = /^(?:(\d+)-)?(?:(\d+):)?(\d+):(\d+(?:\.\d+)?)$/.exec(time);
	const [, days = "0", hours = "0", minutes, secs] = match ?? [];
	if (minutes === undefined || secs === undefined) throw new Error(`ps: unexpected CPU time "${time}"`);
	return Number(days) * 86_400 + Number(hours) * 3_600 + Number(minutes) * 60 + Number(secs);
}

/** CPU time used so far by the process `root` and every process under it. */
async function cpuSeconds(root: number): Promise<number> {
	const processes = (await run("ps", ["-axo", "pid=,ppid=,time="]))
		.trim()
		.split("\n")
		.map((line) => {
			const [pid, ppid, time] = line.trim().split(/\s+/);
			if (pid === undefined || ppid === undefined || time === undefined) throw new Error(`ps: unexpected line "${line}"`);
			return { pid: Number(pid), ppid: Number(ppid), seconds: seconds(time) };
		});
	const tree = new Set([root]);
	let total = 0;
	// ps lists a parent before its children only by chance, so walk until no process joins the tree.
	for (let grew = true; grew; ) {
		grew = false;
		for (const p of processes) {
			if (!tree.has(p.pid) && tree.has(p.ppid)) {
				tree.add(p.pid);
				grew = true;
			}
		}
	}
	for (const p of processes) if (tree.has(p.pid)) total += p.seconds;
	return total;
}

/** Jev's probability, 0 to 1, that the program is stuck. */
async function stuckProbability(
	ctx: ExtensionContext,
	program: Terminal,
	look: Look,
	cpuMeanwhile: number,
	signal: AbortSignal,
): Promise<number> {
	const state = {
		command: program.argv.join(" "),
		folder: program.cwd,
		minutes_running: Math.round((Date.now() - program.created_ms) / 60_000),
		minutes_without_new_output: INTERVAL_MS / 60_000,
		cpu_seconds_used_meanwhile: Math.round(cpuMeanwhile),
		last_output: look.output,
	};
	const instructions =
		"Is this background program stuck, so that it will never end nor do more useful work (waiting for input nobody " +
		"sends, a lock, a dead connection, an endless loop), rather than a server or a watcher idle while it waits for " +
		"requests or changes, or a long job still working?";
	const { answer } = await askJev(ctx, state, { type: "noul", instructions }, signal);
	if (answer.type !== "noul") throw new Error(`jev: asked a noul question, got a ${answer.type} answer`);
	return answer.noul;
}

/** Looks at each program once; returns the looks the next round compares with. */
async function lookAtPrograms(
	pi: ExtensionAPI,
	ctx: ExtensionContext,
	self: string,
	previous: Map<string, Look>,
	signal: AbortSignal,
): Promise<Map<string, Look>> {
	const looks = new Map<string, Look>();
	for (const program of await programsOf(self)) {
		const screen = await run("hc", ["read", program.address, "--lines", String(OUTPUT_LINES)]);
		// The screen is mostly blank rows under the program's last line.
		const output = screen.split("\n").map((line) => line.trimEnd()).join("\n").trim().split("\n").slice(-OUTPUT_LINES).join("\n");
		const look = { output, cpuSeconds: await cpuSeconds(program.pid) };
		looks.set(program.address, look);
		const before = previous.get(program.address);
		if (before === undefined || before.output !== look.output || Date.now() - program.created_ms < JUDGED_AFTER_MS) continue;

		// A process of the tree that ended takes its CPU time with it: count no less than nothing.
		const cpuMeanwhile = Math.max(0, look.cpuSeconds - before.cpuSeconds);
		const stuck = await stuckProbability(ctx, program, look, cpuMeanwhile, signal);
		if (stuck < STUCK_FROM) continue;

		await run("hc", ["kill", program.address]);
		looks.delete(program.address);
		const label = program.name ?? program.address;
		const minutes = Math.round((Date.now() - program.created_ms) / 60_000);
		pi.sendMessage(
			{
				customType: "background-watchdog",
				content:
					`background-watchdog killed the background program ${label} (\`${program.argv.join(" ")}\`) after ${minutes} ` +
					`minutes: its output had not changed for ${INTERVAL_MS / 60_000} minutes, it used ${Math.round(cpuMeanwhile)} s ` +
					`of CPU meanwhile, and Jev judged it stuck (${stuck.toFixed(2)}). Its output is still readable with ` +
					`\`hc read ${program.address}\`; remove it with \`hc rm ${program.address}\` once you no longer need it.`,
				display: true,
			},
			{ triggerTurn: true },
		);
	}
	return looks;
}

async function watch(pi: ExtensionAPI, ctx: ExtensionContext, self: string, signal: AbortSignal): Promise<void> {
	let previous = new Map<string, Look>();
	for (;;) {
		await delay(INTERVAL_MS, undefined, { signal, ref: false });
		try {
			previous = await lookAtPrograms(pi, ctx, self, previous, signal);
		} catch (error: unknown) {
			if (signal.aborted) return;
			// The programs keep running as they would without the watchdog; the next round tries again.
			ctx.ui.notify(`background-watchdog: ${error instanceof Error ? error.message : String(error)}`, "error");
		}
	}
}

export default function (pi: ExtensionAPI) {
	let session: AbortController | undefined;

	pi.on("session_start", (_event, ctx) => {
		const self = process.env.HC_TERMINAL_ID;
		if (self === undefined) return;
		const stop = new AbortController();
		session = stop;
		watch(pi, ctx, self, stop.signal).catch((error: unknown) => {
			if (stop.signal.aborted) return;
			ctx.ui.notify(`background-watchdog stopped: ${error instanceof Error ? error.message : String(error)}`, "error");
		});
	});

	pi.on("session_shutdown", () => session?.abort());
}
