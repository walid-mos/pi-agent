# pi-agent

User-level configuration for [Pi](https://github.com/earendil-works/pi), checked out at `~/.pi/agent`.

`.gitignore` is an allowlist, so that credentials, sessions, the managed install and caches can never be committed.

`claude-skills` links every user skill Pi loads into the skill directories of the other agents, so they read the same
files: `~/.claude/skills` for Claude Code and `~/.gemini/config/skills` for Antigravity. The links it made in each
are recorded in that directory's `.pi-links.json`.

This repository is public. Third-party packages and private skills live in `~/.config/pi` (see its README), which
`settings.json` loads as one local package, so this repository names none of them.

## Checks

From the repository root, put Node.js, Git, chezmoi, and Bend on `PATH`. Bend's verdict check needs the
matching Lean version on `PATH` or a compiled kernel at `$BENDTT`. Use the workflow in
`.github/workflows/checks.yml` for the tested tool versions and the email template's `package.json`
for its pnpm version. Then run:

```sh
npm ci --ignore-scripts
pnpm --dir skills/alerts/assets/email-template install --frozen-lockfile
npm run check
```

This runs the Pi layout checker, extension type-check and portable tests, both Bend proofs and generated-file comparisons,
and the email template's format, lint, type, and build checks. Use `npm test` for a faster extension-only pass
or `node --test extensions/<name>/<module>.test.ts` to run a single test file.

Run `npm run test:terminal` on a configured Mac to test the transcript through the real Pi terminal. It loads
this checkout's `look` extension. `skills/pi-config/scripts/capture-screen.sh --help` describes the capture
settings. The command needs Pi, Python 3, the capture fonts and palette, and a configured default model. It
opens a generated session without making a model request.

## Magpie

`models.json.tmpl` declares the `magpie` provider. chezmoi renders it into `models.json` with the machine's gateway
address, so the rendered file is never tracked. The API key stays in each Mac's login Keychain and `auth.json` reads
it with a key command, so it is never written to a file: `pi-magpie-key MAGPIE_KEY_<machine>` (from the dotfiles)
copies it from Infisical and writes that command, on a new machine and after every rotation. Pi caches a key command
that fails or times out, so that command must not depend on the network.

Edit the router policy in `proofs/routing/policy.bend` and its contract in `proofs/routing/laws.bend`. From that directory,
regenerate `policy.mjs` with `bend policy.bend -o policy.mjs` and `router.json` with `node render.mjs > router.json`.
Run `sh check-policy.sh` to verify the laws and generated files. `sh apply.sh` backs up the gateway configuration,
replaces the managed groups in place and applies the provider context caps declared in `policy.bend`. `sh check-live.sh`
checks for drift against the groups and context caps and compares logged Pi turns with the decisions predicted by the
policy. The replay uses the classifier's logged answers as input. The `magpie` skill holds the rules for routing changes.
The runtime Bend generates into `policy.mjs` carries the license in `proofs/checkpoint/bend-license.txt`.

## Compaction

`extensions/checkpoint` replaces Pi's compaction. Before the context reaches a ceiling chosen with `/ceiling`, for one
session or as the default kept in the machine-local `checkpoint.json`, it replaces older context with a checkpoint, and
`history_read` reads the originals back; `/checkpoint` shows its state. Pi's own compaction keeps its default
`compaction.reserveTokens`, so it fires only at the edge of a model's window, and the extension answers it too: a
reserve set in `settings.json` would lower the highest ceiling `/ceiling` offers. How it works is in the header of
`extensions/checkpoint/index.ts`.

The decision to reuse a background checkpoint runs the JavaScript emitted from `proofs/checkpoint/policy.bend`.
After changing the policy, regenerate `policy.mjs` with `bend policy.bend -o policy.mjs` in that directory.
Run `sh proofs/checkpoint/check-policy.sh` from the repository root with Bend and its verdict kernel available to
check the laws and compare the checked-in module byte for byte with the compiler output. The generated runtime's
license is in `proofs/checkpoint/bend-license.txt`.

## Browser MCP servers

`mcp.json` puts its browser servers on one shared Chromium: `e2e` acts on pages, `chrome` (chrome-devtools-mcp) only
inspects them. Their config and pinned tooling are in `pi-vendor/packages/web-tools`; the browser owner `pi-chromium`,
the launcher `pi-chrome-mcp` and the install script come from the dotfiles. `chrome` is `hidden` with an allowlist in
`toolExposure`, so a tool added by an update stays unreachable until someone classifies it: after updating
chrome-devtools-mcp, run `pi mcp list` and classify the new names. The skill `web` holds the rules for using them.

## New machine

The dotfiles (chezmoi) clone this repository into `~/.pi/agent` and set up `~/.config/pi` with the repositories it
holds. Without the dotfiles:

```sh
git clone git@github.com:walid-mos/pi-agent.git ~/.pi/agent   # before installing Pi, or merge into the existing dir
```

Then run `pi-magpie-key MAGPIE_KEY_<machine>` in a terminal of the GUI session, since `auth.json` is not tracked.
