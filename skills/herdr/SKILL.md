---
name: herdr
description: Our rules for driving Herdr - the Herdr App window (spaces, tabs, panes) through herdr-app, and persistent terminals, programs and coding agents through herdr-core (hc), on this machine or another machine of the user. Use when starting, delegating to, watching, messaging or cleaning up agents or long-running programs in terminals, when changing what the user sees in the Herdr window, or when working across the user's machines with hc.
---

# Herdr: terminals, agents and the app window

Herdr ships its own agent manuals inside its binaries, always matching the installed version. This skill only says
which manual to read and adds our local rules; it never replaces the manuals.

## Read the manual first

Before the first Herdr command of a task, read the relevant manual in full:

- `hc --skill`: herdr-core, persistent terminals, programs and agents (start, read, send, wait, clean up, other
  machines, files). This is the one to use for any work done in a terminal.
- `herdr-app --skill`: the Herdr App window only (spaces, tabs, panes, focus, layout): what the user sees.

If a command is missing or behaves differently from what you expect, read `hc <command> --help` or
`herdr-app commands` rather than guessing. Never rely on a copy of a manual kept elsewhere: it may be outdated.

## Our rules

- **Copying herdr-core to another machine needs the user's explicit go** for that machine: `hc machine add --install`,
  `hc machine update`, or any other copy. A request that names the machine and asks to set Herdr up there is that go;
  otherwise ask. `hc machine add` without `--install`, to a machine that already has herdr-core, is fine.
- Machine names: read them with `hc machine ls` (the `name` field is the address prefix, as in `name/t7`). If the
  user's wording does not match one name exactly, ask; do not add, rename or remove machines unless asked.
- A new machine must first be reachable over SSH with a verified host key (see the `tailscale` skill and
  `~/.ssh/AGENTS.md`); an agent CLI on it gets its credentials through the `infisical` skill, never typed in a terminal.
- Name every terminal you start and give it an exact scope. Clean up the terminals you started when the task ends.
  Keep work the user wants to return to in an independent tab. For hidden work that must outlive you, use `--outlive-parent`.
- An agent you started that stops on a prompt: read the screen (`hc read`). A harmless prompt, as the global
  `AGENTS.md` defines it under Silent blockers (a trust dialog for a folder is one), is accepted at once with
  `hc keys`, without asking the user. Any other prompt is the user's: tell them which prompt it is and where, and
  carry on with the work that does not need that agent.
- `hc send` delivers a message, never a command: the text reaches the other agent marked as coming from you, so a
  slash command sent this way (`/compact`, for example) is read as plain text and does nothing.
- Long or slow commands (builds, installs, deploys, tests) run in an hc terminal, not in your own shell.
- A run that goes on while nobody is at the machine (an agent, a long test suite) starts under `caffeinate -is`:
  otherwise the Mac goes to sleep, which freezes the run and fails every test that measures time.
- Before starting several heavy programs or agents at once, read `references/machine-load.md`: how much the
  machine can carry and what to do when it struggles.
- Secrets follow the `infisical` skill. Keep secret values out of the terminal, `hc send` and task descriptions.

## Launch agents the user needs to see

From your pane in the local Herdr window, run [scripts/launch-agent.sh](scripts/launch-agent.sh) with `sh`. It needs
`hc`, `herdr-app` and `jq`.

```sh
sh ~/.pi/agent/skills/herdr/scripts/launch-agent.sh split <name> pi [args...]
sh ~/.pi/agent/skills/herdr/scripts/launch-agent.sh tab <name> pi [args...]
```

- Use `split` for a sub-agent the user needs to see or interact with, including a Pi that will call `ask_user_secret`.
  It keeps the parent-child relationship. Fleet + dock shows the child in its dock; other layouts give it a side pane in your tab.
- Use `orchestrator` instead of `split` for a work-together orchestrator: Fleet + dock pins it above the other sub-agents.
- Use `tab` for an independent agent the user asked to start. It opens a named tab in your space and has its own lifetime.
- Use plain `hc run --bg` for background workers that need no pane.

The script resolves the caller from `HC_TERMINAL_ID` and keeps the selected workspace in place. Focus-based commands
such as `terminal.keep`, `terminal.open` and `tab.new` without `--space` can use someone else's workspace.
