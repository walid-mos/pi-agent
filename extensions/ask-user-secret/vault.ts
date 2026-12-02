import { spawn } from "node:child_process";
import { homedir } from "node:os";
import { fileURLToPath } from "node:url";
import { type Static, Type } from "typebox";

export const VaultTarget = Type.Object({
	projectId: Type.String({ pattern: "^[a-zA-Z0-9][a-zA-Z0-9-]*$", maxLength: 100 }),
	environment: Type.String({ pattern: "^[a-zA-Z0-9][a-zA-Z0-9_-]*$", maxLength: 80 }),
	path: Type.Optional(Type.String({ pattern: "^/[^\\u0000-\\u001f\\u007f-\\u009f]*$", maxLength: 300 })),
	name: Type.String({ pattern: "^[A-Za-z_][A-Za-z0-9_]*$", maxLength: 255 }),
	replace: Type.Optional(Type.Boolean({ description: "Update an existing key. Omit to create a new key and refuse any overwrite." })),
}, { additionalProperties: false });

export type VaultTarget = Static<typeof VaultTarget>;
const script = fileURLToPath(new URL("../../skills/infisical/scripts/write-secret.sh", import.meta.url));
const WRITE_TIMEOUT_MS = 60_000;

export function writeSecret(target: VaultTarget, value: string, signal?: AbortSignal): Promise<void> {
	signal?.throwIfAborted();
	const home = homedir();
	const timeout = AbortSignal.timeout(WRITE_TIMEOUT_MS);
	const abort = signal ? AbortSignal.any([signal, timeout]) : timeout;
	return new Promise((resolve, reject) => {
		const child = spawn("/bin/bash", [script, target.replace ? "update" : "create", target.projectId, target.environment, target.path ?? "/", target.name], {
			cwd: home,
			env: {
				HOME: home,
				PATH: "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin",
				INFISICAL_PROFILE: process.env.INFISICAL_PROFILE,
				INFISICAL_DISABLE_TELEMETRY: "1",
			},
			detached: true,
			stdio: ["pipe", "ignore", "ignore"],
		});
		const stop = () => {
			if (child.pid === undefined) return;
			try {
				process.kill(-child.pid, "SIGTERM");
			} catch (error) {
				if (!(error instanceof Error && "code" in error && error.code === "ESRCH")) {
					reject(new Error("Could not stop the vault writer. Verify the destination before retrying."));
				}
			}
		};
		abort.addEventListener("abort", stop, { once: true });
		child.on("error", () => reject(new Error("Could not start the vault writer.")));
		// An early exit closes the input pipe. Report the stage from the child's exit code.
		child.stdin.on("error", (error) => {
			if (!("code" in error && error.code === "EPIPE")) {
				stop();
				reject(new Error("Could not deliver the value to the vault writer. Verify the destination before retrying."));
			}
		});
		child.on("close", (code) => {
			abort.removeEventListener("abort", stop);
			if (code === 0) return resolve();
			if (code === 2) return reject(new Error("Vault writer setup failed. Check the local HTTPS vault configuration and the infisical, jq and shasum commands."));
			if (code === 3) return reject(new Error("Infisical did not confirm the write. Check vault access, the target and whether the key already exists before retrying."));
			if (code === 4) return reject(new Error("Infisical accepted the write but read-back verification failed. Check the target before retrying."));
			if (code === 5) return reject(new Error("Vault writer could not remove its protected temporary file. Inspect the pi-secret temporary files before retrying."));
			reject(new Error("Vault write was interrupted. Verify the destination before retrying."));
		});
		child.stdin.end(value);
	});
}
