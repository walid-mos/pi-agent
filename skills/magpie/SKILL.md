---
name: magpie
description: Our rules for changing Magpie routing, groups and model limits - using the Bend policy in ~/.pi/agent/proofs/routing as the single source of truth, proving every change with Bend before touching the gateway, deploying through apply.sh and checking live traffic for drift. Use when adding, changing, removing or debugging a Magpie routing rule, group, member, fallback, effort, affinity or model context cap, or before editing providers.json or running magpie group or magpie model commands, even for a one-line change. Writing Bend laws and proofs stays with bend; Pi UI and extensions stay with pi-config.
---

# Magpie: prove routing changes before applying them

The single source of truth for Magpie's router, groups, failover order and provider context caps is `~/.pi/agent/proofs/routing/policy.bend`, with its contract in `laws.bend` and proofs in `proof.bend`.

## Change through Bend, never directly on the gateway

- Do not hand-edit `providers.json` on the Magpie host or run ad-hoc `magpie group`, `magpie group rule` or `magpie model context` commands to change managed routing state: direct edits drift from `policy.bend` and bypass the laws that catch affinity traps, cost leaks and broken fallbacks.
- Before adding or changing a model reference in `policy.bend`, check `magpie models` on the Magpie host: a delisted or renamed upstream ID is silently skipped at runtime even when `providers.json` parses cleanly.
- If a change alters intended behavior or fixes a routing bug seen in logs, encode the regression as a law in `laws.bend` and prove it in `proof.bend` (follow the `bend` skill). Never weaken an existing law without an explicit user decision.

## Workflow

Run every command from `~/.pi/agent/proofs/routing`:

```sh
bend policy.bend -o policy.mjs
node render.mjs > router.json
sh check-policy.sh
sh apply.sh
sh check-live.sh
```

- `sh check-policy.sh` runs `bend proof.bend --verdict` (`ALL PROOFS CHECK`) and confirms `policy.mjs` and `router.json` match the proven source. Stop if any proof fails and fix the policy or contract before touching the gateway.
- `sh apply.sh` re-runs `check-policy.sh`, backs up the gateway's `providers.json`, replaces the managed groups atomically and applies the provider context caps declared in `policy.bend`.
- `sh check-live.sh` confirms the live gateway matches `router.json` and the declared context caps, then replays Pi's logged `group/router` turns through `policy.mjs` to catch any divergence between what Bend models and what Magpie actually does.
- Commit `policy.bend`, `laws.bend`, `proof.bend`, `policy.mjs`, `router.json` and any script changes together in `~/.pi/agent` so git and the gateway never drift apart.

## Gateway checks

- Run `magpie groups` on the Magpie host after applying and check that no model in a work group is marked `(not served)`.
- Decision-only models in the classifier group can display as `(not served)` in `magpie groups` while working normally; verify the classifier against the gateway's `/v1/systemone` endpoint rather than trusting `magpie groups` alone.
