# Vaults and machine identities

## Contents

- Model
- Registry
- Create a Universal Auth identity (API, user session)
- Use it on the machine
- Rotate or revoke

## Model

| Zone | Machine | Identity | Vault |
|---|---|---|---|
| Admin | none (the user, on their Macs) | none: the user's account | `core` |
| Services | one LXC per service | `<vault>-reader` (one per service) | one per service (e.g. `magpie`) |
| Nextnode | VM (sandbox per domain) | `nextnode-<machine>`; `nextnode-ci-<repo>` (OIDC) | `nextnode` |
| Personal | VM (sandbox per domain) | `perso-<machine>` | `perso` |
| Accor | VM | `accor-<machine>`; `accor-ci-<repo>` (OIDC) | `accor` |

Vault IDs: `scripts/print-reference.sh VAULT_<NAME>_ID`. Projects not in this table (kept as-is from a migration) have no identity
until a consumer appears; decide their vault then.

The scripts take a project **slug**, not its name: the name is the label the user reads in the UI (`Core — Admin`,
`Accor — Product Data Apps`) and may be renamed at any time, while the slug (`core`, `accor-product-data-apps`) is what
code resolves, and the project ID is what identities and machines use.

## Registry

Keep one line per identity. No secret values, no client IDs.

| Identity | Auth | Vault (role) | Where the client secret lives | Created |
|---|---|---|---|---|
| `magpie-reader` | Universal Auth, TTL 1 h | `magpie` (Viewer) | Magpie LXC, `~magpie/.config/infisical/magpie-reader.env` | 2026-11-24 |
| `ops-reader` | Universal Auth, TTL 1 h | `ops` (Viewer) | ops LXC, `/etc/ops/ops-reader.env` (user `ops`) | 2026-11-24 |
| `relay-reader` | Universal Auth, TTL 1 h | `relay` (Viewer) | relay LXC, `/etc/relay/relay-reader.env` (user `relay`) | 2026-11-24 |
| `alerts-reader` | Universal Auth, TTL 1 h | `alerts` (Viewer) | alerts LXC, `/etc/alerts/alerts-reader.env` (user `alerts`) | 2026-12-07 |
| `karakeep-reader` | Universal Auth, TTL 1 h | `karakeep` (Viewer) | Karakeep LXC 177, `/etc/karakeep/karakeep-reader.env` (root) | 2026-12-11 |
| `broker-reader` | Universal Auth, TTL 1 h | `broker` (Viewer) | vmfactory broker LXC 178, `/etc/vmfactory/broker.env` (user `vmfactory`) | 2026-12-12 |
| `nextnode-vm` | Universal Auth, TTL 1 h | `nextnode`, `nextnode-landing`, `nextnode-canary`, `nextnode-canary-hetzner`, `nextnode-elance-fit`, `nextnode-syneva` (Viewer) | nextnode VM (180), `~pot/.config/infisical/nextnode-vm.env` | 2026-12-09 |
| `perso-vm` | Universal Auth, TTL 1 h | `perso` (Viewer) | perso VM (181), `~pot/.config/infisical/perso-vm.env` | 2026-12-09 |
| `accor-vm` | Universal Auth, TTL 1 h | `accor`, `accor-product-data-apps` (Viewer) | accor VM (182), `~pot/.config/infisical/accor-vm.env` | 2026-12-09 |
| `mac-backup-heartbeats-reader` | Universal Auth, TTL 1 h | `mac-backup-heartbeats` (Viewer) | Backup Mac, `~/.config/infisical/mac-backup-heartbeats.env` | 2026-12-15 |
| `ops-triage-reader` | Universal Auth, TTL 1 h | `ops-triage` (Viewer) | Ops triage LXC (CT 200), `/etc/ops-triage/pass-clef.env` (root) | 2026-12-15 |
| `nextnode-ops-triage` | Universal Auth, TTL 1 h | `nextnode` (Viewer) | Ops triage LXC (CT 200), `/etc/ops-triage/pass-clef.env.pre-isolated` (root, inactive rollback) | 2026-12-16 |
| `ops-triage-github-reader` | Universal Auth, TTL 1 h | `ops-triage-github` (Viewer) | Provisioned for CT 178 PR publisher (`/etc/ops-triage-pr-publisher/infisical.env`, undeployed) | 2026-12-16 |
| `perso-mail-writer` | Universal Auth, TTL 1 h | `perso-mail` (Member) | perso VM (181), `~pot/.config/infisical/perso-mail-writer.env` | 2026-12-18 |
| `mail-gate-reader` | Universal Auth, TTL 1 h | `mail-gate` (Viewer) | mail-gate LXC (CT 201), `/etc/mail-gate/infisical.env` (user `mail-gate`) | 2026-12-18 |

Copies of a secret in more than one vault:
- `RESEND_API_KEY` of `nextnode-landing` (`prod`, root) is copied to `core:/tools/alerts` (Mac fallback in `send-alert.sh`) and to `alerts:/` (CT 176 mailer). After a rotation, copy it to both with `scripts/copy-secret.sh`.
- `MAIL_FROM`, `MAIL_TO`, and `ALERT_LOGO_URL` are mirrored between `core:/tools/alerts` and `alerts:/`.
- `ALERTS_API_TOKEN` is shared across `alerts:/` (server verification), `ops:/alerts` (homelab watchers), `core:/tools/alerts` (Mac watchdog), and `mac-backup-heartbeats:/` (scheduled backup confirmations). Rotate these copies together.
- `GITHUB_TOKEN_PI_NEXTNODE` (read-only fine-grained PAT for `NextNodeSolutions/pi-nextnode`) is mirrored between `perso:/tools/github` and `accor:/tools/github` so both VMs auto-sync the shared NextNode harness. Rotate in both together.
- The vmfactory broker (CT 178) cannot read `core`, so the `core:/homelab/reference` values it reads are copied to `broker:/homelab/reference`; `bash scripts/list-secret-names.sh broker main /homelab/reference` names them. After changing one in `core`, copy it again with `scripts/copy-secret.sh`.
- `MAGPIE_KEY` of `nextnode:/magpie` is copied to `ops-triage:/magpie` so isolated triage workers reach Magpie without reading the broad `nextnode` vault. Rotate both copies together.
- `GITHUB_APP_ID`, `GITHUB_APP_INSTALLATION_ID`, and `GITHUB_APP_PRIVATE_KEY` (`nextnode-agents` GitHub App) of `nextnode:/tools/github` are copied to `ops-triage-github:/tools/github` for CT 178 single-repo clone and Draft PR tokens. Rotate all copies together.
- `GITHUB_APP_ID`, `GITHUB_APP_INSTALLATION_ID`, and `GITHUB_APP_PRIVATE_KEY` (`nextnode-agents` GitHub App) of `nextnode:/tools/github` are copied to `ops:/discord-deploys` so CT 171's `#pret-a-deployer` bot can mint down-scoped (`actions: write`, `contents: read`, `metadata: read`) 1 h tokens. Rotate in both together.
- `DISCORD_ADMIN_BOT_TOKEN` of `core:/tools/discord` is copied to `ops:/discord-deploys/DISCORD_DEPLOY_BOT_TOKEN` (per user choice to reuse the Admin bot for CT 171's `#pret-a-deployer` Gateway bot). Rotate in both together.
- `MAIL_GATE_PERSO_TOKEN` of `mail-gate` (`staging`, `/`) is copied to `magpie:/mcp` so Magpie injects the downstream bearer credential for `mail-gate-perso` at runtime without storing it in `library.json`. Rotate both copies together.

GitHub credentials by vault (all `main`, folder `/tools/github`):
- `core`: `GITHUB_TOKEN` (org-scoped fine-grained PAT for NextNodeSolutions) is kept intentionally for admin use; do not delete it or copy it to a Pot VM.
- `nextnode`: `GITHUB_APP_ID`, `GITHUB_APP_INSTALLATION_ID`, `GITHUB_APP_PRIVATE_KEY` (`nextnode-agents` GitHub App); VM 180 exchanges these for 1 h tokens via `~pot/.local/bin/pot-gh-token`.
- `perso`: `GITHUB_TOKEN` (`perso-vm` fine-grained PAT scoped to personal repositories) and `GITHUB_TOKEN_PI_NEXTNODE` (read-only for `pi-nextnode`); VM 181 routes between them via `~pot/.local/bin/git-credential-pot`.
- `accor`: `GITHUB_TOKEN_ACCOR` (org fine-grained PAT), `GITHUB_TOKEN_WALID_MOS` (classic PAT required for collaborator repositories outside the org), and `GITHUB_TOKEN_PI_NEXTNODE` (read-only for `pi-nextnode`); VM 182 routes between them via `~pot/.local/bin/git-credential-pot`.

Accounts outside Infisical opened with secrets from here: the agent's Bitwarden account, from `core:/tools/bitwarden`
(environment `main`: `BW_CLIENTID`, `BW_CLIENTSECRET`, `BW_PASSWORD`). It is a member of the user's Bitwarden
organization with edit rights on one collection, the agent's: it reads, creates, edits and deletes the items there,
and nothing else. Its organization and collection names are read with `bw list organizations` and
`bw list collections`.

Copies outside Infisical: `core:/homelab/magpie/MAGPIE_KEY_<machine>` sits in that Mac's login Keychain (item
`pi-magpie`), because Pi cannot wait on the network for its key. After a rotation, run `pi-magpie-key
MAGPIE_KEY_<machine>` on that Mac.

`core:/tools/inco-console/INCO_CONSOLE_SESSION` (the signed-in session of the Inco console, not a login) sits in each
Mac's login Keychain (item `herdr-usage-inco`), because the Herdr App's `usage` mod reads the console every few
minutes. `~/.config/herdr-app/mods/usage/inco.mjs` makes and refreshes the copy by itself; its header says when.

## Create a Universal Auth identity (API, user session)

The CLI has no identity commands; use the API of the instance with the user's session token passed through a file
descriptor, never as an argument:
`tok=$(infisical user get token --plain --silent); curl -H @<(printf 'Authorization: Bearer %s\n' "$tok") ...`.
Create the vault first if needed: `infisical sm projects create --name <vault> --slug <vault>` (slugs need 5+ characters),
then give it exactly the environments it needs (`environments create` / `environments delete --force -y`).

1. `GET /api/v1/organization` for the organization ID.
2. `POST /api/v1/identities` `{"name", "organizationId", "role": "no-access"}`.
3. `POST /api/v1/auth/universal-auth/identities/{id}` with `accessTokenTTL` and `accessTokenMaxTTL` at 3600.
4. `POST /api/v2/workspace/{projectId}/identity-memberships/{id}` `{"role": "viewer"}`.
5. `GET /api/v1/auth/universal-auth/identities/{id}` for the client ID, then
   `POST .../client-secrets` `{"description", "ttl": 0, "numUsesLimit": 0}`: pipe the JSON through `jq` into an env file
   (`INFISICAL_DOMAIN=...`, `INFISICAL_UNIVERSAL_AUTH_CLIENT_ID=...`, `INFISICAL_UNIVERSAL_AUTH_CLIENT_SECRET=...`)
   written over SSH into `0600`, owned by the service user; compare hashes. The machine cannot read `core`, so the domain
   travels in this file.
6. Check isolation: `GET /api/v2/workspace/{projectId}/identity-memberships` on every other project must not list it.

## Use it on the machine

```sh
set -a; . ~/.config/infisical/<identity>.env; set +a
INFISICAL_TOKEN=$(infisical login --method=universal-auth --plain --silent); export INFISICAL_TOKEN
unset INFISICAL_UNIVERSAL_AUTH_CLIENT_ID INFISICAL_UNIVERSAL_AUTH_CLIENT_SECRET
infisical run --projectId <vault id> --env main --path /<folder> -- env -u INFISICAL_TOKEN <command>
```

Install the CLI with the official package command for the distribution (see `infisical-setup`); on a root-only LXC,
drop `sudo` from the documented commands.

## Rotate or revoke

Create the new client secret first, deploy it, test, then revoke the old one (`POST .../client-secrets/{secretId}/revoke`).
To remove access entirely: delete the project membership, then the identity, then `rm -P` the file on the machine.
