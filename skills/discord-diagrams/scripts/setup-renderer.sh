#!/bin/sh
# Install the diagram renderer's runtime dependencies outside the git checkout.
# Usage: sh setup-renderer.sh [--check]
#   --check  exit 0 when every dependency resolves from Node, 1 otherwise; installs nothing.
set -eu

# Outside the skills checkout so node_modules never lands in git; overridable for tests and Pots.
PI_DIAGRAM_RENDERER_DIR="${PI_DIAGRAM_RENDERER_DIR:-$HOME/.local/share/pi-diagram-renderer}"

# Exact versions so every machine and Pot renders identically; bump them here only.
# Pele renders Mermaid syntax to SVG without a browser (never Mermaid.js).
PELE_VERSION="1.13.0"
# resvg rasterizes SVG to PNG in Rust, so no Chromium is needed (keeps 2 GiB Pots safe).
RESVG_VERSION="2.6.2"
# ELK lays out grouped graphs and routes edges around nodes.
ELKJS_VERSION="0.12.2"
# dagre lays out flat layered graphs faster than ELK.
DAGRE_VERSION="3.1.5"
# The brand fonts as static TTF files (resvg reads no WOFF2): Pots have no system fonts,
# and the renderer measures text from the very files resvg draws it with, so no label clips.
JAKARTA_VERSION="0.4.2"
JETBRAINS_MONO_VERSION="0.4.1"

# The modules render-diagram.mjs requires; --check resolves each of them.
REQUIRED_MODULES="pele @resvg/resvg-js elkjs @dagrejs/dagre @expo-google-fonts/plus-jakarta-sans @expo-google-fonts/jetbrains-mono"

# Prints each module that does not resolve to stderr and fails when any is missing.
check_modules() {
  if [ ! -d "$PI_DIAGRAM_RENDERER_DIR/node_modules" ]; then
    echo "missing $PI_DIAGRAM_RENDERER_DIR/node_modules" >&2
    return 1
  fi
  # createRequire anchored in the renderer directory resolves exactly what render-diagram.mjs will load.
  # shellcheck disable=SC2016,SC2086 # the JS template literal is not shell; REQUIRED_MODULES splits into one argument per module.
  node --input-type=module -e '
import { createRequire } from "node:module";
import { join } from "node:path";
const require = createRequire(join(process.argv[1], "package.json"));
let missing = 0;
for (const name of process.argv.slice(2)) {
  try { require.resolve(name); } catch (error) { console.error(`cannot resolve ${name}: ${error.code}`); missing += 1; }
}
process.exit(missing === 0 ? 0 : 1);
' "$PI_DIAGRAM_RENDERER_DIR" $REQUIRED_MODULES
}

if [ "${1:-}" = "--check" ]; then
  if check_modules; then exit 0; fi
  echo "diagram renderer not ready in $PI_DIAGRAM_RENDERER_DIR: run sh $0" >&2
  exit 1
fi

if [ "$#" -gt 0 ]; then
  echo "unknown argument: $1 (usage: sh $0 [--check])" >&2
  exit 1
fi

command -v node >/dev/null 2>&1 || { echo "node is not installed: install Node.js 24 or newer" >&2; exit 1; }
command -v pnpm >/dev/null 2>&1 || { echo "pnpm is not installed: install it (corepack enable pnpm) and rerun sh $0" >&2; exit 1; }

mkdir -p "$PI_DIAGRAM_RENDERER_DIR"

cat >"$PI_DIAGRAM_RENDERER_DIR/package.json" <<EOF
{
  "name": "pi-diagram-renderer",
  "private": true,
  "type": "module",
  "dependencies": {
    "pele": "$PELE_VERSION",
    "@resvg/resvg-js": "$RESVG_VERSION",
    "elkjs": "$ELKJS_VERSION",
    "@dagrejs/dagre": "$DAGRE_VERSION",
    "@expo-google-fonts/plus-jakarta-sans": "$JAKARTA_VERSION",
    "@expo-google-fonts/jetbrains-mono": "$JETBRAINS_MONO_VERSION"
  }
}
EOF

log="$(mktemp)"
trap 'rm -f "$log"' EXIT
# The release-age gate stays on: a refused version is reported, never bypassed.
if ! (cd "$PI_DIAGRAM_RENDERER_DIR" && pnpm install --silent) >"$log" 2>&1; then
  cat "$log" >&2
  echo "pnpm install failed in $PI_DIAGRAM_RENDERER_DIR (see above)" >&2
  exit 1
fi

if ! check_modules; then
  echo "pnpm install finished but the modules do not resolve from $PI_DIAGRAM_RENDERER_DIR" >&2
  exit 1
fi
