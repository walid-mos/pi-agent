---
name: alerts
description: Our rules for alerting the user - email through Resend as the primary alert channel, how alerts are sent without exposing secrets, what an alert body must contain, and the boundary with Discord for action items. Use when sending an alert or notification to the user, writing or changing a watcher, monitor, backup job, cron or LaunchAgent that reports a condition or failure, or deciding whether something is an alert by email or an action item for Discord, even for a one-line change. Secrets and vault changes stay with infisical; saving a watcher or LaunchAgent to dotfiles stays with chezmoi.
---

# Alerts: sending alerts to the user by email

Email through Resend is the primary channel for alerting the user. Sending goes through one shared script,
`scripts/send-alert.sh`, which renders the React Email template in `assets/email-template` with
`@nextnode-solutions/email-manager` (both HTML and plain-text fallback) so no watcher or agent duplicates API calls or
handles mail credentials directly.

## Channel boundary

- **Email (this skill):** alerts — anything detected asynchronously that the user needs to know about (a watcher
  triggering, a scheduled check failing, a service or backup problem, a threshold crossed, a release becoming ready).
- **Discord (handled separately):** actions to perform. Do not wire Discord notifications here and do not fall back to
  macOS push notifications (`osascript display notification`), `ntfy`, or another ad-hoc channel when alerting the user
  unless the user explicitly asked for it, because fragmented channels cause alerts to be missed.

## Sending an alert

Run `scripts/send-alert.sh` (from this skill's directory, or `~/.pi/agent/skills/alerts/scripts/send-alert.sh` from a
watcher or LaunchAgent). It needs `bash`, `infisical` (logged in as the user), and `node`, plus the built package in
`assets/email-template` (installed from its frozen lockfile and built by the dotfiles `chezmoi apply` script).

```sh
~/.pi/agent/skills/alerts/scripts/send-alert.sh "<subject>" "<body text>"
```

For multi-line bodies or prompts, omit the second argument (or pass `-`) and pipe the plain-text body on stdin so
quotes, `$` signs, and backticks are never expanded by the shell:

```sh
~/.pi/agent/skills/alerts/scripts/send-alert.sh --severity warning --source <name> "<subject>" <<'EOF'
...
EOF
```

- Optional flags before `<subject>`: `--severity info|success|warning|error` (defaults to `info`), `--source <name>`,
  `--prompt <text>`, `--action-url <https-url>`, and `--action-label <text>`.
- Bullet lines (`- ...`, with optional `[OK]` / `[RÉTABLI]` / `[NOUVEAU]` / `[ÉCHEC]` / `[RAPPEL]` prefixes) render as
  a bordered NextNode status list; command/log lines (`Pour ... : <cmd>`, `Consulte ... : <path>`) render in an
  actions block; a block delimited by standalone `---` lines renders as a copyable monospace agent prompt well.
- Status icons (`icon-{success,error,warning,info}-v1.png`) are resolved relative to `ALERT_LOGO_URL` so the public
  repository never hardcodes asset domains.
- It prints nothing on success and exits non-zero with the cause on stderr on failure.
- It reads `RESEND_API_KEY`, `MAIL_FROM`, `MAIL_TO`, and optional `ALERT_LOGO_URL` at run time from Infisical
  (`core:/tools/alerts`, environment `main`) through `~/.config/infisical/core.env`, and only inside the Node child that
  sends to Resend. Never hardcode an email address, sender domain, logo URL, or API key in a script, skill, or
  LaunchAgent.
- If `core.env` is missing, `assets/email-template` is not built, or the user's Infisical session has expired,
  `scripts/send-alert.sh` fails loudly: stop and report it rather than falling back to a local file or another
  notification tool.

## What goes into an alert

- **Subject:** short and specific to the source and event (`<source>: <condition>` or `<service> <version>: <event>`),
  so alerts are scannable in an inbox.
- **Body:** plain text, self-contained for someone reading away from the terminal:
  1. What happened (the observed fact, version, host, or error).
  2. When follow-up work will be handed to an agent (such as updating a service and cleaning up a workaround), include a
     copy-pasteable prompt between standalone `---` lines (or via `--prompt`) listing every exact target, step,
     verification check, and cleanup item so the user can hand it straight to an agent without reconstructing context.
  3. How to stop the alert if a scheduled job repeats it.

## Watchers and scheduled jobs

- Call `~/.pi/agent/skills/alerts/scripts/send-alert.sh` instead of embedding `curl` or `infisical run` in each watcher,
  so credentials, rendering, retries, and error handling live in one place.
- Set `EnvironmentVariables.PATH` in a LaunchAgent plist to include `/opt/homebrew/bin` (for `infisical` and `node`),
  because `launchd` runs with a minimal `PATH` that omits Homebrew binaries.
- Alert on check failures too (network error, upstream format change, missing tool), so silence means "checked and
  nothing to report" rather than a broken monitor. If sending the alert itself fails, log the error to stderr (the
  job's log) and exit non-zero.
- `scripts/send-alert.sh` reads from `core`, which has no machine identity and uses the user's CLI session on their
  Macs (used by Mac agents and cross-watchdogs that must work even if Proxmox is down). Unattended homelab services
  and watchers on Proxmox must never be granted access to `core`: they send alerts through the dedicated `alerts` LXC
  service (backed by its own `alerts` vault and Universal Auth `alerts-reader` identity).
