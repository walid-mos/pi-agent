import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import { CURSOR_MARKER, Input, renderFakeCursor, Text, truncateToWidth } from "@earendil-works/pi-tui";

const MAX_LENGTH = 4096;
const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });
const ENTRY_TIMEOUT_MS = 5 * 60_000;
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/;
const PASTE_START = "\x1b[200~";
const PASTE_END = "\x1b[201~";

export function showSecretDialog(ctx: ExtensionContext, purpose: string, destination: string, signal?: AbortSignal) {
	signal?.throwIfAborted();
	const timeout = AbortSignal.timeout(ENTRY_TIMEOUT_MS);
	const expiry = signal ? AbortSignal.any([signal, timeout]) : timeout;
	let cancel: (() => void) | undefined;
	return ctx.ui.custom<string | undefined>((tui, theme, _keys, done) => {
		let input = new Input();
		let focused = false;
		let error = "";
		const finish = (value: string | undefined) => {
			// Drop the editor and its undo and paste history before resuming the tool.
			input = new Input();
			done(value);
		};
		input.onSubmit = (value) => {
			if (error) return;
			if (!value.trim() || value.length > MAX_LENGTH || CONTROL.test(value)) {
				error = `Use 1–${MAX_LENGTH} characters on one line.`;
				return;
			}
			finish(value);
		};
		cancel = () => finish(undefined);
		input.onEscape = cancel;
		expiry.addEventListener("abort", cancel, { once: true });
		return {
			get focused() { return focused; },
			set focused(value: boolean) { focused = value; },
			invalidate() {},
			dispose() { input = new Input(); },
			render(width: number) {
				const summary = new Text([
					theme.fg("accent", theme.bold("Ask User Secret")), purpose, destination, "",
				].join("\n"), 0, 0).render(width);
				const length = [...graphemes.segment(input.getValue())].length;
				const dots = "•".repeat(Math.min(length, Math.max(0, width - 3)));
				const mask = `${dots}${focused ? CURSOR_MARKER : ""}${renderFakeCursor(" ")}`;
				const help = error ? theme.fg("warning", error) : theme.fg("dim", "Enter writes to the vault · Esc cancels");
				return [...summary, truncateToWidth(`› ${mask}`, width), ...new Text(help, 0, 0).render(width)];
			},
			handleInput(data: string) {
				if (data.startsWith(PASTE_START) && data.endsWith(PASTE_END) && CONTROL.test(data.slice(PASTE_START.length, -PASTE_END.length))) {
					error = "Paste a single line without tabs or control characters.";
				} else {
					const before = input.getValue();
					input.handleInput(data);
					if (input.getValue() !== before) error = "";
				}
				tui.requestRender();
			},
		};
	}, { blocked: { kind: "auth", message: "Waiting for a secret" } }).finally(() => {
		if (cancel) expiry.removeEventListener("abort", cancel);
	});
}
