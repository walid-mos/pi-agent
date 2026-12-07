/**
 * background-watchdog — kills a background program of this session once Jev judges it stuck.
 *
 * A program an agent starts in the background (`hc run --bg`) has no time limit: one waiting for something that never
 * comes (input nobody sends, a lock nobody frees) holds its terminal, and the agent waiting for its end, for hours.
 * Every 15 minutes the extension looks at the plain programs the terminal running this Pi started. A program that has
 * run for 45 minutes and whose output has not changed since the previous look goes to Jev, with its command, its last
 * output, the processes under it, their network sockets, and how long its output has stayed the same and the CPU time
 * its processes used meanwhile. When Jev judges it stuck, the extension kills it and tells the agent why; its output
 * stays readable with `hc read`.
 *
 * The output alone does not tell a stuck task from an idle server: `node --test` waiting forever on a child that reads
 * stdin had printed passing tests, which read as work in progress, and Jev judged it working. Its processes, their
 * idle CPU and the absence of any socket are what show that it waits for nothing that will come.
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
// hc, ps and lsof answer within a second; past this they are not answering.
const COMMAND_TIMEOUT_MS = 10_000;
// A command line can hold kilobytes of flags: its start names the program and its end usually names what it works on.
const COMMAND_HEAD = 100;
const COMMAND_TAIL = 200;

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

/** A program's output, with when a look first saw it and the CPU time its processes had used by then. */
type Look = { output: string; since: number; cpuSeconds: number };

/** A program's processes: their ids, their command lines and the CPU time they used so far. */
type Tree = { pids: number[]; commands: string[]; cpuSeconds: number };

/** What Jev reads about a program whose output has stayed the same. */
type Quiet = { output: string; minutes: number; cpuSeconds: number; processes: string[]; sockets: string[] };

/** Runs a command and returns its output; an exit code in `okCodes` is a result, not a failure. */
function run(file: string, args: string[], okCodes: readonly number[] = []): Promise<string> {
	return new Promise((resolveOutput, reject) => {
		execFile(file, args, { timeout: COMMAND_TIMEOUT_MS, maxBuffer: 16 * 1024 * 1024 }, (error, stdout, stderr) => {
			if (error && !(typeof error.code === "number" && okCodes.includes(error.code)))
				reject(new Error(`${file} ${args.join(" ")}: ${stderr.trim() || error.message}`));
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

function shorten(command: string): string {
	if (command.length <= COMMAND_HEAD + COMMAND_TAIL) return command;
	return `${command.slice(0, COMMAND_HEAD)} … ${command.slice(-COMMAND_TAIL)}`;
}

/** The process `root` and every process under it. */
async function processTree(root: number): Promise<Tree> {
	const processes = (await run("ps", ["-axww", "-o", "pid=,ppid=,time=,command="]))
		.trim()
		.split("\n")
		.map((line) => {
			const [, pid, ppid, time, command = ""] = /^\s*(\d+)\s+(\d+)\s+(\S+)(?:\s+(.*))?$/.exec(line) ?? [];
			if (pid === undefined || ppid === undefined || time === undefined) throw new Error(`ps: unexpected line "${line}"`);
			return { pid: Number(pid), ppid: Number(ppid), seconds: seconds(time), command };
		});
	const tree = new Set([root]);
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
	const members = processes.filter((p) => tree.has(p.pid));
	return {
		pids: members.map((p) => p.pid),
		commands: members.map((p) => shorten(p.command)),
		cpuSeconds: members.reduce((total, p) => total + p.seconds, 0),
	};
}

/** The network sockets the processes hold, as lsof names them: `TCP 127.0.0.1:4321 (LISTEN)`. */
async function socketsOf(pids: number[]): Promise<string[]> {
	if (pids.length === 0) return [];
	// lsof exits 1 when one of the processes holds no socket, which is a result here.
	const lines = (await run("lsof", ["-nP", "-a", "-i", "-p", pids.join(",")], [1])).trim().split("\n");
	// The first line is the header; each socket ends with its protocol, its address and, for TCP, its state.
	return lines.slice(1).map((line) => {
		const [, socket] = /\s(\S+\s+\S+(?:\s+\(\S+\))?)$/.exec(line) ?? [];
		if (socket === undefined) throw new Error(`lsof: unexpected line "${line}"`);
		return socket;
	});
}

/** Jev's probability, 0 to 1, that the program is stuck. */
async function stuckProbability(
	ctx: ExtensionContext,
	program: Terminal,
	quiet: Quiet,
	signal: AbortSignal,
): Promise<number> {
	const state = {
		command: program.argv.join(" "),
		folder: program.cwd,
		minutes_running: Math.round((Date.now() - program.created_ms) / 60_000),
		minutes_without_new_output: quiet.minutes,
		cpu_seconds_used_meanwhile: Math.round(quiet.cpuSeconds),
		processes: quiet.processes,
		network_sockets: quiet.sockets,
		last_output: quiet.output,
	};
	const instructions =
		"Is this background program stuck, so that it will never end nor do more useful work (waiting for input nobody " +
		"sends, a lock, a dead connection, an endless loop), rather than a server or a watcher idle while it waits for " +
		"requests or changes, or a long job still working? A program that listens on a port is a server; one meant to " +
		"run until it is stopped (a watcher, tail -f) also waits in silence, so silence proves nothing for either. A task " +
		"meant to end by itself (tests, a build, an install, a script, a download) that printed nothing new, used almost " +
		"no CPU and holds no network connection for a quarter of an hour or more is waiting for something that will not " +
		"come.";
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
		const tree = await processTree(program.pid);
		const before = previous.get(program.address);
		// Output the previous look saw already keeps that look: its quiet time and CPU count from when it first showed.
		const look = before?.output === output ? before : { output, since: Date.now(), cpuSeconds: tree.cpuSeconds };
		looks.set(program.address, look);
		if (look !== before || Date.now() - program.created_ms < JUDGED_AFTER_MS) continue;

		const quiet = {
			output,
			minutes: Math.round((Date.now() - look.since) / 60_000),
			// A process of the tree that ended takes its CPU time with it: count no less than nothing.
			cpuSeconds: Math.max(0, tree.cpuSeconds - look.cpuSeconds),
			processes: tree.commands,
			sockets: await socketsOf(tree.pids),
		};
		const stuck = await stuckProbability(ctx, program, quiet, signal);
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
					`minutes: its output had not changed for ${quiet.minutes} minutes, its processes used ` +
					`${Math.round(quiet.cpuSeconds)} s of CPU meanwhile and held ${quiet.sockets.length} network sockets, and Jev ` +
					`judged it stuck (${stuck.toFixed(2)}). Its output is still readable with ` +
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
