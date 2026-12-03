/**
 * look — the one place that decides how Pi's transcript looks. It draws every tool call, Pi's and every
 * extension's, as part of a frame that groups a run of calls (calls with nothing drawn between them).
 *
 * Pi draws each call as its own row, with a blank line before it. A row that draws nothing gets no blank line, so
 * the first row of a run draws the frame of the whole run and the other rows draw nothing: `transcript.ts` keeps the
 * order of calls and breaks, each row records what it saw of its call, and the first row reads them all when the
 * screen is painted. Each tool's own renderer still runs, so its state and output stay Pi's; the frame shows that
 * output under the call when it is expanded (`ctrl+o`).
 *
 * The hidden-thinking label is emptied, since a label between two calls would split their run.
 *
 * The footer (`footer.ts`) and the input box (`editor.ts`) are drawn here too, with the same glyphs and frame pieces
 * (`style.ts`), so one place decides how Pi looks.
 */

import type { ExtensionAPI, ExtensionContext, Theme, ToolRenderers } from "@earendil-works/pi-coding-agent";
import { type Component, Container } from "@earendil-works/pi-tui";

import { FrameEditor } from "./editor.ts";
import { footer } from "./footer.ts";
import { mcpRenderers } from "./mcp.ts";
import { markPrompt, trimUserMessages } from "./user-message.ts";
import { entryItems, type Item, messageItems, runOf } from "./transcript.ts";
import { GLYPHS } from "./style.ts";
import { type Call, drawRun } from "./view.ts";

/**
 * Puts the answer mark before the agent's words, so they stand apart from the tool frames. Only before a heading or a
 * paragraph: in front of a list, a table, a quote or code it would change what the markdown means.
 */
function markAnswer(markdown: string): string {
	const lead = /^\s*/.exec(markdown)?.[0] ?? "";
	const body = markdown.slice(lead.length);
	if (!body) return markdown;
	const heading = /^#{1,6}\s+/.exec(body);
	if (heading) return `${lead}${heading[0]}${GLYPHS.answer} ${body.slice(heading[0].length)}`;
	if (/^([-*+>|]|\d+[.)]\s|```|~~~)/.test(body)) return markdown;
	return `${lead}${GLYPHS.answer} ${body}`;
}

/** The context Pi passes a tool renderer, which Pi's package does not export by name. */
type ToolRenderContext = Parameters<NonNullable<ToolRenderers["renderCall"]>>[2];

export default function look(pi: ExtensionAPI) {
	const state = footer(pi);
	// Pi keeps one markdown transformer per extension: it marks both your messages and the agent's.
	pi.registerMarkdownTransformer((markdown, { messageType }) => (messageType === "user" ? markPrompt(markdown) : markAnswer(markdown)), {
		messageTypes: ["assistant", "user"],
	});
	trimUserMessages();
	const calls = new Map<string, Call>();
	/** Items of the session's branch, as last read. */
	let saved: Item[] = [];
	/** Items of the messages seen since, which the branch may not hold yet; their calls are dropped once it does. */
	let recent: Item[][] = [];
	let items: Item[] = [];
	let theme: Theme | undefined;
	const thinkingShown = () => pi.getSettings().hideThinkingBlock !== true;

	const join = () => {
		const known = new Set(saved.flatMap((item) => (item.kind === "call" ? [item.id] : [])));
		items = [...saved, ...recent.flat().filter((item) => item.kind === "break" || !known.has(item.id))];
	};
	const readBranch = (ctx: ExtensionContext) => {
		saved = ctx.sessionManager.getBranch().flatMap((entry) => entryItems(entry, thinkingShown()));
		join();
	};

	pi.on("session_start", async (_event, ctx) => {
		calls.clear();
		recent = [];
		readBranch(ctx);
		if (!ctx.hasUI) return;
		ctx.ui.setHiddenThinkingLabel("");
		const { autocompleteMaxVisible } = pi.getSettings() as { autocompleteMaxVisible?: number };
		ctx.ui.setEditorComponent(
			(tui, editorTheme, keybindings) =>
				new FrameEditor(tui, editorTheme, keybindings, { embedWorkingStatus: true, autocompleteMaxVisible }, () => ctx.ui.theme, state),
		);
	});
	pi.on("session_tree", async (_event, ctx) => {
		recent = [];
		readBranch(ctx);
	});
	pi.on("session_compact", async (_event, ctx) => readBranch(ctx));
	pi.on("message_start", async (event) => {
		recent.push(messageItems(event.message, thinkingShown()));
		join();
	});
	/** Replaces the items of the message in progress, or adds them when its start came before this extension loaded. */
	const updateLast = (message: Parameters<typeof messageItems>[0]) => {
		const last = messageItems(message, thinkingShown());
		if (recent.length) recent[recent.length - 1] = last;
		else recent.push(last);
	};
	pi.on("message_update", async (event) => {
		updateLast(event.message);
		join();
	});
	pi.on("message_end", async (event, ctx) => {
		updateLast(event.message);
		readBranch(ctx);
	});
	pi.on("agent_end", async (_event, ctx) => {
		recent = [];
		readBranch(ctx);
	});

	/** Draws the run of its call when that call opens the run, and nothing otherwise. */
	class Run implements Component {
		constructor(readonly id: string) {}
		render(width: number): string[] {
			const run = (runOf(items, this.id) ?? [this.id]).flatMap((id) => calls.get(id) ?? []);
			if (!theme || run[0]?.id !== this.id) return [];
			return drawRun(run, theme, width);
		}
		invalidate(): void {}
	}
	const nothing = new Container();

	/** The context of a call with the tool renderer's own previous component, which it may reuse. */
	const forInner = <T extends ToolRenderContext>(context: T, lastComponent: Component | undefined): T =>
		Object.assign(Object.create(context) as T, { lastComponent });

	const record = (name: string, context: ToolRenderContext): Call => {
		const call = calls.get(context.toolCallId) ?? {
			id: context.toolCallId,
			name,
			args: {},
			cwd: context.cwd,
			outputPad: context.outputPad,
			executionStarted: false,
			partial: false,
			error: false,
			expanded: false,
			durationMs: undefined,
			result: undefined,
			output: undefined,
		};
		calls.set(call.id, call);
		Object.assign(call, {
			args: (context.args ?? {}) as Record<string, unknown>,
			cwd: context.cwd,
			outputPad: context.outputPad,
			executionStarted: context.executionStarted,
			error: context.isError,
			expanded: context.expanded,
			durationMs: context.durationMs,
		});
		return call;
	};

	/** Components the tool's own renderer returned last, per call, handed back to it as its `lastComponent`. */
	const innerCall = new Map<string, Component>();

	pi.registerToolRenderer((toolName, next) => {
		const own = next();
		return {
			renderShell: "self",
			renderCall(args, rowTheme, context) {
				theme = rowTheme;
				record(toolName, context);
				// The tool's renderer keeps its state (an edit's diff preview, a command's timer) from this call.
				const inner = own?.renderCall?.(args, rowTheme, forInner(context, innerCall.get(context.toolCallId)));
				if (inner) innerCall.set(context.toolCallId, inner);
				return context.lastComponent instanceof Run ? context.lastComponent : new Run(context.toolCallId);
			},
			renderResult(result, options, rowTheme, context) {
				theme = rowTheme;
				const call = record(toolName, context);
				call.result = result as Call["result"];
				call.partial = options.isPartial;
				call.expanded = options.expanded;
				call.output = own?.renderResult?.(result, options, rowTheme, forInner(context, call.output));
				return nothing;
			},
		};
	});
	// A resolver registered later is what `next()` returns to the frame's: the frame draws its output.
	mcpRenderers(pi);
}
