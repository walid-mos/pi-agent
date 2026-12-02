import { defineTool, type ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Text } from "@earendil-works/pi-tui";
import { Type } from "typebox";
import { showSecretDialog } from "./dialog.ts";
import { VaultTarget, writeSecret } from "./vault.ts";

const Params = Type.Object({
	purpose: Type.String({ minLength: 1, maxLength: 200, pattern: "^[^\\u0000-\\u001f\\u007f-\\u009f]+$", description: "Explain what the secret unlocks. Supply a description only." }),
	kind: Type.Union([Type.Literal("password"), Type.Literal("token"), Type.Literal("code"), Type.Literal("other")]),
	destination: Type.Literal("infisical"),
	infisical: VaultTarget,
}, { additionalProperties: false });

type Details = { status: "cancelled" } | { status: "stored"; name: string };

export default function askUserSecret(pi: ExtensionAPI): void {
	pi.registerTool(defineTool<typeof Params, Details>({
		name: "ask_user_secret",
		label: "Ask User Secret",
		description: "Ask the user to enter a machine credential in a masked local dialog. The user sees the Infisical project ID, environment, folder, key and write action before confirming. The tool returns only the outcome and key name. Use only when the exact vault and key have been established. Website logins use the browser's login flow.",
		promptSnippet: "Request a machine credential through a masked dialog and store it in the agreed vault key",
		promptGuidelines: ["If a machine credential needs to be supplied by the user, use ask_user_secret with the agreed vault and key. Keep secret values out of chat and tool arguments."],
		parameters: Params,
		executionMode: "sequential",
		async execute(_id, { purpose, kind, infisical }, signal, _onUpdate, ctx) {
			if (ctx.mode !== "tui") throw new Error("Ask User Secret requires the interactive Pi terminal.");
			if (!purpose.trim()) throw new Error("The secret request needs a purpose.");
			const action = infisical.replace ? "Replace" : "Create";
			const folder = infisical.path ?? "/";
			const target = `Infisical project ${infisical.projectId} · ${infisical.environment} · ${folder}`;
			const value = await showSecretDialog(ctx, `${kind} · ${purpose.trim()}`, `${action} ${infisical.name}\n${target}`, signal);
			if (value === undefined) {
				return { content: [{ type: "text", text: "The user cancelled the secret request before the vault write." }], details: { status: "cancelled" } };
			}
			await writeSecret(infisical, value, signal);
			return { content: [{ type: "text", text: `${infisical.name} was stored and verified in Infisical.` }], details: { status: "stored", name: infisical.name } };
		},
		renderCall(args, theme) {
			// Streamed and replayed arguments can be incomplete. Only show a validated key name.
			const name = args.infisical?.name;
			const suffix = typeof name === "string" && /^[A-Za-z_][A-Za-z0-9_]{0,254}$/.test(name) ? `  ·  ${name}` : "";
			return new Text(theme.fg("toolTitle", theme.bold("Ask User Secret")) + suffix, 0, 0);
		},
	}));
}
