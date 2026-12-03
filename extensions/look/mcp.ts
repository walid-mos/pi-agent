/**
 * Draws the results of the e2e and chrome MCP servers with `mcp-format.ts`, wrapped in Pi's Text; look's frame draws
 * their call line. A collapsed result keeps only its first wrapped line, where the frame would keep a few. Every other
 * tool keeps what the other resolvers give it.
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Text } from "@earendil-works/pi-tui";

import { formatResult, type Result, type Theme } from "./mcp-format.ts";

/** The name Pi gives a tool of the servers drawn here: the server, then the tool. */
const DRAWN = /^mcp__(e2e|chrome)__(.+)$/;

/** A Text that draws only its first wrapped lines. */
class Lines extends Text {
	maxLines = Infinity;

	render(width: number): string[] {
		return super.render(width).slice(0, this.maxLines);
	}
}

/** The previous component of the slot, updated in place, or a new one. */
function lines(content: string, maxLines: number, context: { lastComponent?: unknown }): Lines {
	const component = context.lastComponent instanceof Lines ? context.lastComponent : new Lines("", 0, 0);
	component.setText(content);
	component.maxLines = maxLines;
	return component;
}

/** Registered after look's frame, so the frame shows this output under the call. */
export function mcpRenderers(pi: ExtensionAPI): void {
	pi.registerToolRenderer((toolName, next) => {
		if (!DRAWN.test(toolName)) return next();
		return {
			...next(),
			renderResult: (result, { expanded }, theme, context) => {
				const content = formatResult(result as Result, expanded, context.isError, theme as Theme);
				return lines(content, expanded ? Infinity : 1, context);
			},
		};
	});
}
