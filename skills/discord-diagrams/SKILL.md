---
name: discord-diagrams
description: Our rules for delivering diagrams in Discord - rendering Mermaid, Pele and React Flow diagrams as inline PNG attachments by default without Chromium, adding an interactive HTML link button only when requested, and enforcing Pele over Mermaid.js. Use when answering a Discord request with a diagram, schema, flowchart, architecture view, sequence or state machine, when a user asks for Mermaid, Pele or React Flow in Discord, or before publishing an HTML diagram link to a Discord channel, even for a one-line change. Web pages and HTML artifacts stay with frontend; Discord server administration stays with discord-admin.
---

# Discord diagrams: inline PNG previews and on-demand interactive views

Discord cannot embed an arbitrary iframe in a message, and publishing a standalone HTML page for a static diagram forces
the reader out of the chat. Render every Discord diagram to an opaque, high-DPI PNG and attach it directly to the reply;
add an interactive HTML link only when the user explicitly asks to pan, zoom, drag, or explore.

## Renderer setup

The renderer runs purely in Node (`pele`, `elkjs`, `@dagrejs/dagre`, `@resvg/resvg-js`) with zero Chromium, keeping peak
memory low enough for 2 GiB Pots without launching a browser or raising VM memory. Its dependencies live outside this
git repository in `${PI_DIAGRAM_RENDERER_DIR:-$HOME/.local/share/pi-diagram-renderer}`.

Run `scripts/setup-renderer.sh` once per machine or container (needs `sh`, `node` 24+, and `pnpm`):

```sh
sh ~/.pi/agent/skills/discord-diagrams/scripts/setup-renderer.sh --check \
  || sh ~/.pi/agent/skills/discord-diagrams/scripts/setup-renderer.sh
```

The script is idempotent, prints nothing on success, and exits non-zero with an actionable error on stderr if `pnpm` is
missing or installation fails.

## Choosing a format

| The diagram... | Format flag | Source |
|---|---|---|
| is a flowchart, sequence, state, ER, class, mindmap or other Mermaid diagram where nodes are labels | `--format pele` (`--format mermaid` is an alias) | Mermaid text |
| carries structured cards, statuses, metrics, nested groups, or needs an interactive React Flow view | `--format reactflow` | JSON matching [references/reactflow-schema.md](references/reactflow-schema.md) |

- Never use Mermaid.js: Pele renders the same Mermaid syntax without a browser. If Pele refuses a diagram or exits
  non-zero, report Pele's exact error to the user rather than switching to Mermaid.js.
- Never type node coordinates by hand for React Flow: `scripts/render-diagram.mjs` lays out the graph automatically
  with `elkjs` (default whenever groups are present) or `@dagrejs/dagre` (flat graphs only).

## Rendering to PNG

Run `scripts/render-diagram.mjs` (needs `node` and the renderer dependencies installed by `scripts/setup-renderer.sh`):

```sh
node ~/.pi/agent/skills/discord-diagrams/scripts/render-diagram.mjs \
  --in /tmp/diagram.mmd \
  --out /tmp/diagram.png \
  [--format auto|pele|mermaid|reactflow] \
  [--theme light|dark] \
  [--title "<short diagram title>"] \
  [--scale <number>] \
  [--interactive <out-dir>]
```

- `--in` accepts a file path or `-` for stdin; `--format auto` detects `.json` (or stdin JSON with a `nodes` array) as
  `reactflow` and Mermaid text as `pele`.
- Keep the default `--theme light` unless the user asks for dark mode: both themes render onto an opaque padded canvas
  so labels stay legible in both Discord light and dark themes (never transparent PNGs).
- Keep diagram labels in plain Latin/ASCII text (no emoji or pictographs such as `✓`/`✗`): the renderer uses the bundled
  Plus Jakarta Sans and JetBrains Mono fonts and exits non-zero on unsupported glyphs rather than drawing empty boxes.
  Use React Flow's `status` field for semantic markers.
- On success, stdout is a single JSON line (`format`, `png`, `width`, `height`, `bytes`, `interactiveHtml`). Exit code 2
  means the renderer dependencies are not installed yet: run `scripts/setup-renderer.sh` and retry.

## Posting to Discord

Use the `call` tool on channel `discord` (or `pots call discord` from the shell) with `POST /channels/<channel_id>/messages`,
passing the local PNG path as `file` and replying via `message_reference` so the image lands in the triggering channel
or thread:

```json
{
  "content": "Deployment pipeline",
  "file": "/tmp/diagram.png",
  "message_reference": { "message_id": "<triggering_message_id>" }
}
```

- Keep `content` to a concise title or takeaway rather than repeating in prose what the diagram already shows.
- Do not publish a static diagram with `artifact publish` or paste a raw URL in `content`.
- Remove temporary input, PNG, and output directories under `/tmp` after Discord accepts the upload.

## Interactive diagrams on request

Add an interactive view only when the user explicitly asks to drag nodes, zoom, pan, filter, inspect details, or open an
interactive link.

1. Render a `reactflow` spec with both `--out /tmp/diagram.png` and `--interactive /tmp/diagram-interactive` to generate
   the PNG preview and a self-contained `<out-dir>/index.html`.
2. Publish the directory with `artifact publish <slug> /tmp/diagram-interactive` to get its tailnet URL.
3. Attach the PNG with a Discord Link Button (`style: 5`) instead of a raw URL in `content`, avoiding duplicate link
   preview embeds:

```json
{
  "content": "Deployment pipeline",
  "file": "/tmp/diagram.png",
  "message_reference": { "message_id": "<triggering_message_id>" },
  "components": [
    {
      "type": 1,
      "components": [
        {
          "type": 2,
          "style": 5,
          "label": "Open interactive diagram",
          "url": "<artifact_url>"
        }
      ]
    }
  ]
}
```
