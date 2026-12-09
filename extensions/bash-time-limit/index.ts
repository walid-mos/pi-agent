/**
 * bash-time-limit — runs every foreground `bash` call with a five-minute time limit.
 *
 * Pi's bash tool declares no default time limit, so an unguarded call can hold a session indefinitely, while an agent
 * that invents its own per-call limit routinely picks 8–60 seconds and kills normal work (tests, builds, typechecks,
 * git, secret lookups) mid-flight. Every foreground bash call now gets the five-minute limit: calls without a timeout
 * or with a shorter one are raised to it, and calls asking for more are refused with the way to run them in the
 * background instead, where the agent stays free and is told when they end. The user's own `!` commands are not tool
 * calls and keep no limit.
 */

import { type ExtensionAPI, isToolCallEventType } from "@earendil-works/pi-coding-agent";

// The user's rule: a command that may run longer than five minutes runs in the background.
const LIMIT_SECONDS = 300;

const BASH_GUIDELINE =
	`Foreground bash calls already run with a ${LIMIT_SECONDS}-second time limit; leave \`timeout\` unset ` +
	"instead of guessing a shorter one, and run longer commands in the background with `hc run --bg`.";

export default function (pi: ExtensionAPI) {
	pi.on("before_agent_start", (event) => {
		const existing = event.systemPromptOptions.toolGuidelines.bash ?? [];
		if (!existing.includes(BASH_GUIDELINE)) {
			event.systemPromptOptions.toolGuidelines.bash = [...existing, BASH_GUIDELINE];
		}
	});

	pi.on("tool_call", (event) => {
		if (!isToolCallEventType("bash", event)) return;
		if (event.input.timeout !== undefined && event.input.timeout > LIMIT_SECONDS) {
			return {
				block: true,
				reason:
					`A foreground bash call is limited to ${LIMIT_SECONDS} seconds and this one asked for ` +
					`${event.input.timeout}. Run a longer command in the background with \`hc run --bg\` and wait for ` +
					"it with `hc wait`, as the herdr skill says.",
			};
		}
		event.input.timeout = LIMIT_SECONDS;
	});
}
