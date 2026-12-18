# React Flow diagram JSON schema

Input specification for `scripts/render-diagram.mjs --format reactflow` (or `--format auto` on `.json` / stdin JSON
containing a `nodes` array). The renderer validates every field strictly and exits non-zero on invalid graphs rather
than guessing.

## Top-level fields

| Field | Required | Type | Rules |
|---|---|---|---|
| `nodes` | yes | array | Non-empty array of node objects with unique `id` values |
| `edges` | yes | array | Array of edge objects (may be empty `[]`) |
| `title` | no | string | Optional diagram title shown in the canvas header (overridden by `--title`) |
| `subtitle` | no | string | Optional concise context line under the title |
| `direction` | no | `"LR" \| "TB"` | Flow direction; defaults to `"LR"` |
| `layout` | no | `"elk" \| "dagre"` | Automatic layout engine; defaults to `"elk"` when any group exists |

Positions are never supplied in the JSON: the renderer computes all coordinates automatically. Use `"elk"` whenever any
node has `type: "group"` or `parentId`, and reserve `"dagre"` for flat trees or layered graphs without groups.

## Node object

| Field | Required | Type | Rules |
|---|---|---|---|
| `id` | yes | string | Unique identifier referenced by `parentId`, `source`, and `target` |
| `label` | yes | string | Primary visible title of the card or group |
| `type` | no | `"card" \| "group"` | Defaults to `"card"`; `"group"` creates a labeled container around its children |
| `parentId` | no | string | ID of an existing `"group"` node; cycles and dangling IDs are rejected |
| `subtitle` | no | string | Secondary role or technology line under `label` |
| `badge` | no | string | Short pill label (environment, layer, protocol) |
| `status` | no | `"ok" \| "warn" \| "error" \| "info"` | Semantic status indicator |
| `accent` | no | boolean | Highlights the primary focal node when `true` |
| `fields` | no | array | Up to 6 compact `{ "label": string, "value": string }` key-value rows |
| `details` | no | string | Longer description shown in the side panel when selected in interactive mode |

## Edge object

| Field | Required | Type | Rules |
|---|---|---|---|
| `source` | yes | string | Must match an existing node `id` |
| `target` | yes | string | Must match an existing node `id` |
| `id` | no | string | Optional unique edge identifier |
| `label` | no | string | Short protocol, action, or transition label |
| `animated` | no | boolean | Set `true` only to show active flow or movement, never as decoration |
| `dashed` | no | boolean | Dashed stroke for optional, async, or fallback paths |

## Example

```json
{
  "title": "Deployment pipeline",
  "subtitle": "Edge request to homelab service",
  "direction": "LR",
  "layout": "elk",
  "nodes": [
    {
      "id": "client",
      "label": "Client",
      "subtitle": "Discord / Browser",
      "accent": true
    },
    {
      "id": "cluster",
      "type": "group",
      "label": "Homelab"
    },
    {
      "id": "api",
      "parentId": "cluster",
      "label": "API Gateway",
      "subtitle": "Worker",
      "badge": "prod",
      "status": "ok",
      "fields": [
        { "label": "Latency", "value": "12 ms" }
      ],
      "details": "Validates requests and routes traffic inside the tailnet."
    }
  ],
  "edges": [
    {
      "id": "e1",
      "source": "client",
      "target": "api",
      "label": "HTTPS",
      "animated": true,
      "dashed": false
    }
  ]
}
```
