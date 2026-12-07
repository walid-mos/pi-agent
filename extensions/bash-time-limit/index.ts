/**
 * bash-time-limit — limits every foreground `bash` call to five minutes.
 *
 * Pi's bash tool has no time limit unless the call gives one, so a command that never ends holds the session until
 * someone aborts it. A call without a limit gets this one; a call asking for more is refused with the way to run it
 * in the background instead, where the agent stays free and is told when it ends. The user's own `!` commands are
 * not tool calls and keep no limit.
 */

import { type ExtensionAPI, isToolCallEventType } from "@earendil-works/pi-coding-agent";

// The user's rule: a command that may run longer than five minutes runs in the background.
const LIMIT_SECONDS = 300;

export default function (pi: ExtensionAPI) {
	pi.on("tool_call", (event) => {
		if (!isToolCallEventType("bash", event)) return;
		if (event.input.timeout === undefined) {
			event.input.timeout = LIMIT_SECONDS;
			return;
		}
		if (event.input.timeout > LIMIT_SECONDS) {
			return {
				block: true,
				reason:
					`A foreground bash call is limited to ${LIMIT_SECONDS} seconds and this one asked for ` +
					`${event.input.timeout}. Run a longer command in the background with \`hc run --bg\` and wait for ` +
					"it with `hc wait`, as the herdr skill says.",
			};
		}
	});
}
