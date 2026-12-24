---
name: infisical
description: Our rules for the user's self-hosted Infisical - reading and copying secrets without ever exposing them, giving any repository (the user's or a client's) its secrets and environment variables from outside it, without a `.env` and without any trace of Infisical in the repository, the vault (project) and machine identity model, homelab reference values, backups, restore tests and upgrades of the instance. Use whenever a task reads, writes, moves or rotates a secret, needs a secret, an API key, a token or an environment variable to run, test or deploy code, meets or is about to create a `.env` file, is about to add anything about Infisical to a repository, creates a project or a machine identity, gives a machine access to secrets, or maintains the Infisical server. Takes precedence over the generic infisical-* skills, which remain the reference for general documentation.
---

# Infisical: the user's self-hosted secrets

This skill holds **our rules**. For general product documentation (CLI flags, auth methods, SDKs, Docker and Kubernetes
deployment, roles), read the vendored official skills `infisical-setup`, `infisical-self-host` and
`infisical-access-control`. When they disagree with this file, this file wins.

## Where the values are

- `~/.config/infisical/core.env`: `INFISICAL_DOMAIN` and `INFISICAL_CORE_ID`, rendered by chezmoi from each machine's
  local data (never committed). Source it first: `. ~/.config/infisical/core.env`. Missing file: stop and ask the user.
- `core:/homelab/reference`: every other identifier (vault IDs, service URLs, tailnet name, tag registry, network
  plan). Not secret, but private: read them with `scripts/print-reference.sh NAME`, never copy them into a repository.
- The CLI user session belongs to the user. An agent running unattended must not borrow it (see identities below).

## Secret handling rules

1. **No value on screen, in a log, in shell history or in a command argument.** Only names, counts and SHA-256 hashes
   may be printed.
2. Values move through **pipes** or **files created with `umask 077` and destroyed with `rm -P` (macOS) or `shred -u`
   (Linux)**, in a temporary directory outside any repository that is emptied even on failure (`trap`).
3. Write with `infisical secrets set NAME=@file` (the CLI reads the file) and never `NAME=value`.
4. Read inside `infisical run ... -- sh -c '...'` and use the variable there; strip every variable the child does not
   need (`env -u ...`, including `INFISICAL_TOKEN` when a machine token was exported) before launching a program.
5. **Every copy is verified**: hash the source and the destination value and compare (`scripts/copy-secret.sh` does it).
6. Never run `docker compose config`, `env`, `printenv` or `set` where secrets are loaded; never `cat` a `.env`, and never read a systemd `.service` unit (`cat`, `systemctl cat`) without stripping `Environment=` secret lines, because installers such as `magpie daemon install` inline keys into `.service` files (move such keys into a `0600` `EnvironmentFile=` instead).
7. Anything printed by mistake is treated as leaked: tell the user and rotate it.
8. Before running a diagnostic against a credential store, decide which fields may leave it. Prefer the application's status or list command. If a script must parse a response, validate its shape and emit only explicitly allowed fields inside the process that reads it. For a remote file, do that on the remote machine before SSH returns any output. A schema probe may print field names and types, never an object or list of records.
9. For Infisical inventory, run `bash scripts/list-secret-names.sh SLUG ENV /FOLDER` from this skill's directory. It uses the authorized local CLI session and requests an example env with empty assignments. It emits only secret names. For a program that needs the values, use the runtime injection workflow below.

## Secrets of a repository

Every repository the user works in, their own or a client's, takes its secrets from Infisical, so that no secret value
is ever written in a working tree. Infisical stays outside the repository: it is the user's private tooling, and the
repository must work the same for anyone who does not have it.

- Do not create or fill a `.env`, or any other file of the working tree, with a secret. If a `.env` already holds
  values, leave it unread and tell the user, who decides whether it moves to the vault.
- A repository has its own vault, with every secret at the root. The local development environment holds every
  variable a development machine needs to run the repository, plain settings included, so that one command gives
  a complete environment.
- The vault is named by the repository's domain skill, or by its `AGENTS.md` when it declares an exception (below).
  If neither names it, ask the user, because a guess from a directory name can read another project's vault; offer
  to record the answer in a domain skill, not in the repository. A skill names the vault by its **slug**, never by its
  name (see "Vaults and identities").
- Run whatever needs the environment through `scripts/run-with-secrets.sh` (run it; it needs `bash`, `infisical` and `jq`):

  ```sh
  bash <this skill's directory>/scripts/run-with-secrets.sh <project-slug> <environment-slug> / -- <command>
  ```

  It finds the vault by its slug, uses the user's CLI session and does not run the command when the vault, the
  environment or the folder is missing or holds no secret. Then report it and have the vault filled; do not fall
  back to a file.
- When code starts reading a new variable, add it to the vault in the same change (for its value, see "Receiving a
  value from the user").

### Nothing of Infisical in the repository

In every repository, the user's own included, nothing committed or pushed may show that Infisical exists or change
how others get their environment. Only the exception below lifts this.

- Nothing of Infisical enters the repository: no `.infisical.json` (even ignored), no `infisical` in a script, a
  `package.json`, a Makefile, a compose file, a CI workflow, a README or a doc, no dependency, no `.gitignore` line,
  and no mention in a commit message, a branch name, a pull request or a ticket.
- The repository's own mechanism stays as it is and its rules still apply (a new variable is documented in its
  `.env.example` when the repository asks for it). Wrap the repository's own commands with `scripts/run-with-secrets.sh` from
  outside instead of changing them.
- If a command takes its environment only from a file and ignores the process environment, stop and ask the user
  rather than writing that file.

Exception: a repository integrates Infisical only when the user decides it. The decision is read in that repository's
`AGENTS.md`, which says what may enter (a config file, scripts, CI, docs); only that enters, and the rest of this
section still holds. When the user asks for an integration in the conversation and the `AGENTS.md` does not record it
yet, propose the lines for it, so the next session knows. A `.infisical.json` or an `infisical` call already in the
repository is not a decision: without the `AGENTS.md` lines, ask.

## Vaults and identities

Free self-hosted Infisical has only built-in project roles (Admin, Member, Viewer, No Access): an identity with access to
a project reads **all** of it. Hence:

- **One vault (project) per trust zone** for the secrets outside a repository (tools, keys, homelab), and a vault
  boundary only counts if it matches a machine (or sandbox) boundary. A repository's environment is the exception:
  its own vault, as in "Secrets of a repository".
- **One identity per workload**, with access to **exactly one vault**, role **Viewer** unless it must write.
- The `core` vault (admin secrets, homelab reference) has **no identity**: only the user's own account.
- **One source per secret**: a secret lives in the vault of its consumer; do not keep copies in several vaults. If a copy
  is ever unavoidable, record it in `references/identities.md` for rotations.
- Platform-native auth first: **OIDC** for GitHub Actions (subject pinned to repository + branch or environment, no
  wildcard); **Universal Auth** only for machines without a platform identity (LXC, VM).
- Access tokens short (TTL 1 h, max TTL 1 h), lockout kept on. Client secrets do not expire but are revocable and stored
  **only** on the machine that uses them (`0600`, owned by the service user), written there directly without display.
- Names: the **slug** is the identifier code uses; the **name** is only a label for the user, and nothing resolves it,
  so it may be renamed at any time. A zone or a service vault is slugged lowercase after itself (`core`, `magpie`), a
  repository's vault `<zone>-<project>` (`accor-product-data-apps`); the label is written for a human scanning a flat
  list, `Zone — Project` (`Nextnode — Landing`, `Accor — Product Data Apps`). Use `Service — <service name>` for LXC
  service vaults so they appear together in the list. Identity `<vault slug>-<purpose>` (for example `magpie-reader`,
  `nextnode-ci-<repo>`).
- Give each vault only the environments whose configuration it manages. Use `Main` (`main`) for a single shared
  configuration. Use `Development` (`dev`), `Staging` (`staging`) and `Production` (`prod`) where the vault manages
  those environments. A vault used only for local development can have just `dev`; deployments may get their
  configuration from another system.
- **Website logins are not kept here**: they live in Bitwarden, and an agent uses only its own Bitwarden collection,
  as the `web` skill says. The credentials that open the agent's Bitwarden account are machine secrets and live here
  (`references/identities.md`).
- Network replaces the paid IP allow-lists: the instance is reachable only through the tailnet, and the tailnet policy
  only lets the intended callers in (see the `tailscale` skill).

Details, creation steps and the current registry: `references/identities.md`.

## Checklists

**New machine identity**
- [ ] The vault exists and holds only what this workload needs.
- [ ] Identity created with organization role `no-access`; Universal Auth attached with TTL 1 h / max 1 h.
- [ ] Membership: Viewer on that one vault. Check that every other project lists no membership for it.
- [ ] Client secret created and piped straight into `0600` on the target; hashes compared; temporary file destroyed.
- [ ] Test from the machine: `infisical run` reads its vault; reading `core` (and one other vault) is **refused**;
      writing is refused for a Viewer.
- [ ] Registry in `references/identities.md` updated.

**Receiving a value from the user** (a new token, a password): never in the chat. In interactive Pi, call
`ask_user_secret` with the agreed project, environment, path and key. The user enters the value in the masked dialog
and presses Enter to authorize the displayed write. The tool pipes the value to `scripts/write-secret.sh`, which uses
Bash, the logged-in `infisical` CLI, `jq` and `shasum` to write the value and compare its read-back hash.
Outside interactive Pi, the user types it directly in the Infisical web UI at the agreed vault and path, or writes it
to a file they create themselves with `umask 077`, which you then send with `secrets set NAME=@file` and destroy.
Confirm by name and hash only.

**Moving a secret** (one source per secret):
- [ ] `scripts/copy-secret.sh` to the destination (creates the folder, compares hashes).
- [ ] Check that nothing references it: search the source vault for `${...NAME}` (names only) and the consumers' code and
      scripts for the old vault ID and path.
- [ ] Switch every consumer to the new location and test it.
- [ ] Delete the source: `infisical sm secrets delete NAME --type shared --yes ...`, then list both sides.
- [ ] Remember that the source keeps the value in its version history and snapshots: rotate the secret if the source
      vault was readable by someone who must not have it.

**Copying many secrets**: `scripts/copy-secret.sh` for one secret; for many, a mapping file and the same pattern
(export the source folder as JSON into a `0600` file, write each value to its own file, `secrets set NAME=@file`, read
back, compare per-key hashes, check that the destination holds exactly the expected names, `rm -P` everything).

**Server operations** (backup, restore test, upgrade): `references/operations.md`.

## CLI pitfalls

- For work the user directs to their other Mac under their own session, use its existing desktop Herdr connection
  (`hc exec --on <mac> infisical login status`) and run the work there. A fresh SSH shell can see a locked login
  Keychain even while the desktop Herdr session can read it. If Infisical reports that the session expired, have
  the user renew it through `infisical login` in a desktop terminal on that Mac. Unattended workloads use the
  identities above.
- `infisical sm secrets delete` defaults to **personal** secrets: pass `--type shared --yes`, then list to confirm.
- Several login profiles can coexist (`infisical profile list`); scripts select one explicitly with `--profile` or
  `INFISICAL_PROFILE`, never by relying on the default during a migration.
- `infisical sm secrets get --recursive -o json` returns names and values without their folder: walk folders with
  `infisical sm folders get` when paths matter.
- Pass `--include-imports=false --expand=false` when copying, so references and imports are not resolved into values.
