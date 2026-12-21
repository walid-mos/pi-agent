---
name: work-together
description: Our rules for working together as a team of long-lived Herdr agents orchestrated and reviewed by Gemini Neon - keeping AGY Neon (or headless Pi on magpie/group/orchestrate on Pots) as the sole orchestrator and reviewer, launching persistent Pi or Claude Code colleagues, balancing quotas where available, delegating heavy Pot work to pool workers, and reviewing before integrating. Use when tackling a complex, multi-part, or long-running task that benefits from parallel colleagues or independent Neon review (proactively, without waiting for /work-together), or when the user invokes /work-together, asks to split work across parallel agents, wants Neon to orchestrate or review Pi or Claude Code terminals, or wants to drain subscriptions across parallel workers. Low-level Herdr commands stay with herdr, Magpie routing changes stay with magpie, VM provisioning stays with nextnode-vmfactory, and standalone Claude Code review passes stay with phase-review.
---

# Work together: Gemini Neon orchestrating persistent Herdr colleagues

Gemini Neon — either Antigravity Neon (`gemini-4-neon-high` or `gemini-4-neon-xhigh`) on a Mac or headless Pi on
`magpie/group/orchestrate` on a Pot — is always the orchestrator and final reviewer, because it is the model the user
trusts for long-horizon alignment, architecture, and judgment. The agents under it are long-lived interactive colleagues
(`pi`, or `claude` where installed, in Herdr terminals) that stay alive across turns, hold context on their domain, and
report back to the orchestrator.

Use this skill proactively on complex, multi-part, or long-running work; keep simple, single-track tasks direct so you
do not add spawn overhead where one turn is faster. How many colleagues to run (up to 6-7 in parallel, subject to
machine load in `~/.pi/agent/skills/herdr/references/machine-load.md`), how to divide the work, when to spawn or retire
a colleague, and what to do yourself are your judgment calls.

## Roles and entry points

- **When you are AGY Neon or a Pi session on `magpie/group/orchestrate` (`$PI_MODEL` is `group/orchestrate`)**: you are
  the orchestrator and reviewer. You own the architecture, every diff, every verification, and every merge; colleagues
  build, investigate, verify, or benchmark on local commits and never push or merge unless explicitly instructed. Never
  silently fall back from `magpie/group/orchestrate` to another model if Neon is unavailable: fail loudly and report the
  blocker so orchestration does not silently degrade.
- **When you are Pi (not on `group/orchestrate`) or Claude Code**: do not self-orchestrate. Choose the first matching
  environment:
  1. If `agy` is installed: check `hc ls` for an existing AGY Neon terminal working on this task and report to it;
     otherwise launch AGY Neon as a child pane, give it the user's goal and your terminal ID (`$HC_TERMINAL_ID`), and
     work under its direction:

```sh
sh ~/.pi/agent/skills/herdr/scripts/launch-agent.sh orchestrator agy-orchestrator agy --model gemini-4-neon-high
```

  2. Else if `hc` is installed and `magpie/group/orchestrate` appears in `pi --list-models` (for example on a Pot):
     check `hc ls` for an existing orchestrator terminal working on this task and report to it; otherwise start a
     headless Pi orchestrator, send it the user's goal and `$HC_TERMINAL_ID`, and work under its direction:

```sh
hc run --bg --name orchestrator -- pi --provider magpie --model group/orchestrate
```

  3. Else (for example inside an isolated worker VM): skip orchestration and work normally.

## Choosing Pi or Claude Code from Magpie quotas

When `agy` is installed on this machine, run [scripts/check-quotas.sh](scripts/check-quotas.sh) with `sh` (needs `ssh`
and `python3`) before spawning colleagues to read each subscription's used percentage against its reset-window elapsed
percentage, sorted by highest positive `slack` first:

```sh
sh ~/.pi/agent/skills/work-together/scripts/check-quotas.sh
```

A positive `slack` means a subscription is lagging behind its reset window (`↻`) and would waste headroom at reset —
prioritize draining it first. Mixing `pi` and `claude` colleagues in the same session is expected.

- **Pi (`pi`)**: launch with its defaults (no `--model` or `--provider` override) so Magpie's `group/router` policy
  distributes turns across providers as designed (see `magpie`). Also prefer `pi` when a colleague needs Pi-only tools
  such as `ask_user_secret`.
- **Claude Code (`claude`)**: draws directly from the Claude subscription; launch interactively with
  `--permission-mode auto` (and `--model` or `--effort` when a specific Claude tier fits the task).

When `agy` is absent (on a Pot, where there is no Herdr App window, no `claude`, and no SSH access to Magpie), skip
`check-quotas.sh` and `claude`, and use `pi` colleagues on `group/router`.

## Launching and working with colleagues

Read `hc --skill` first (`herdr`) for terminal flags, readiness checks, and message delivery.

- **Visible child panes on a Mac with `agy`**: launch colleagues with `launch-agent.sh split` from the target directory
  so every colleague appears as a visible child under `$HC_TERMINAL_ID` in the current Herdr tab, letting the user
  inspect and steer it without cluttering the top-level sidebar:

```sh
(cd <dir> && sh ~/.pi/agent/skills/herdr/scripts/launch-agent.sh split <name> pi)
(cd <dir> && sh ~/.pi/agent/skills/herdr/scripts/launch-agent.sh split <name> claude --permission-mode auto)
```

Reserve plain `hc run --bg` for quick, short-lived calls that do not need a pane, and avoid `launch-agent.sh tab`
unless the user asks for an independent top-level tab.
- **Pool workers on a Pot (headless, no `agy`)**: follow the Pot delegation contract in `~/.pots/bots/AGENTS.md` — never
  run heavy builds, tests, browsers, or parallel coding agents locally on the Pot. Lease pool workers with
  `pot-worker acquire` (which registers each worker in `hc`), launch colleague `pi` sessions on leased workers, and
  release every lease when done:

```sh
hc run --on <worker> --name <colleague> -- pi
pot-worker release <lease_id>
```

- **Offload heavy local Mac work to pool workers**: when a Mac is busy with builds or e2e suites, launch the Pi
  colleague via `vmfactory pi --vm=<domain>` inside `launch-agent.sh split` so compute runs on a worker VM while the
  pane stays attached to Herdr. Include `--repo <owner/name>` for a checkout of the remote default branch.
- **Keep colleagues interactive and persistent**: never use one-shot print modes (`-p`). Reuse a colleague for
  follow-ups, review fixes, and adjacent tasks in its area instead of rebuilding context from scratch.
- **Brief clearly**: for rich tasks, write the brief to a scratch file and send `"Read <path> completely and execute..."`
  once the colleague is ready (`hc wait <name>` then `hc send <name> ...`). State the colleague's exact scope and
  off-limits files, forbid nested subagents unless asked, require local commits only, and ask it to report via
  `hc send $HC_TERMINAL_ID` when done, at a checkpoint, or when blocked.
- **Prevent parallel collisions**: when multiple colleagues edit the same repository at once, give each either disjoint
  files or its own `git worktree` and branch, and delete temporary worktrees and merged branches when integrating so
  nothing is left dangling.
- **Coordinate reactively**: accept harmless folder trust prompts with `hc keys` (`herdr`). Keep doing useful work
  (design, auditing another diff, running checks) while colleagues run; when you need their next report, wait with
  `hc wait --children any` or `hc wait --children all`, never sleep or poll.

## Review and ownership

- Verify every colleague's claim against the actual commits, diffs, and command output before accepting it: colleagues
  can take shortcuts, skip edge cases, or test the wrong setup.
- Send concrete feedback back to the same colleague (`hc send <name>`) so it folds fixes cleanly into its unpushed
  commits. For high-risk invariants or performance-sensitive changes, pairing a builder with a separate verifier or
  benchmarker colleague — or backing invariants with Bend laws (`bend`) — catches issues before integration.
- Before finishing, verify the integrated state on the target branch, remove temporary worktrees and branches, release
  any leased pool workers, and kill finished colleague terminals (`hc kill`).
