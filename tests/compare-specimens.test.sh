#!/bin/sh
set -eu

repo=$(CDPATH= cd -- "$(dirname "$0")/.." && pwd)
script="$repo/skills/web/scripts/compare-specimens.mjs"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

# 1. Zero-width borderStyle (Tailwind preflight 0px solid vs browser 0px none) and <button type="button"> must match.
cat >"$tmp/impl.json" <<'EOF'
{
  "url": "http://app.localhost/verify",
  "lang": "fr",
  "viewport": { "width": 1920, "height": 1080 },
  "components": [
    {
      "role": "button",
      "text": "Submit",
      "attributes": { "type": "button" },
      "rect": { "x": 10, "y": 20, "width": 120, "height": 40 },
      "styles": { "borderWidth": "0px", "borderStyle": "solid", "color": "rgb(0, 0, 0)" }
    },
    {
      "role": "row",
      "text": "Sodas · Perrier, Sprite",
      "attributes": {},
      "rect": { "x": 10, "y": 80, "width": 460, "height": 56 },
      "styles": { "borderWidth": "0px 0px 0px 0px", "borderStyle": "solid", "color": "rgb(0, 0, 0)" }
    },
    {
      "role": "tooltip",
      "text": "+ 6 autres",
      "attributes": {},
      "rect": { "x": 20, "y": 100, "width": 288, "height": 64 },
      "styles": { "borderWidth": "1px", "borderStyle": "solid", "color": "rgb(0, 0, 0)" }
    }
  ]
}
EOF

cat >"$tmp/base.json" <<'EOF'
{
  "url": "http://localhost:50569/verify",
  "lang": "fr",
  "viewport": { "width": 1920, "height": 1080 },
  "components": [
    {
      "role": "button",
      "text": "Submit",
      "attributes": {},
      "rect": { "x": 10, "y": 20, "width": 120, "height": 40 },
      "styles": { "borderWidth": "0px", "borderStyle": "none", "color": "rgb(0, 0, 0)" }
    },
    {
      "role": "row",
      "text": "Sodas · Perrier, Sprite",
      "attributes": {},
      "rect": { "x": 10, "y": 80, "width": 460, "height": 56 },
      "styles": { "borderWidth": "0px", "borderStyle": "none", "color": "rgb(0, 0, 0)" }
    },
    {
      "role": "tooltip",
      "text": "+ 6 autres",
      "attributes": {},
      "rect": { "x": 20, "y": 100, "width": 288, "height": 64 },
      "styles": { "borderWidth": "1px", "borderStyle": "solid", "color": "rgb(0, 0, 0)" }
    }
  ]
}
EOF

out=$(node "$script" "$tmp/impl.json" "$tmp/base.json")
case "$out" in
    "MATCH: 3 identical | 0 differing"*) ;;
    *) echo "Expected MATCH on 3 components, got: $out" >&2; exit 1 ;;
esac

# 2. Visible border style diff on non-zero borderWidth must still fail.
sed 's/"borderStyle": "solid"/"borderStyle": "dashed"/' "$tmp/impl.json" >"$tmp/impl-dashed.json"
if out=$(node "$script" "$tmp/impl-dashed.json" "$tmp/base.json" 2>&1); then
    echo "Expected DIFF on 1px dashed vs 1px solid border, got: $out" >&2
    exit 1
fi
case "$out" in
    *"borderStyle: dashed -> solid"*) ;;
    *) echo "Expected borderStyle diff message, got: $out" >&2; exit 1 ;;
esac

# 3. Document lang mismatch fails by default and passes only with --allow-doc-lang-mismatch.
sed 's/"lang": "fr"/"lang": "en"/' "$tmp/impl.json" >"$tmp/impl-en.json"
if out=$(node "$script" "$tmp/impl-en.json" "$tmp/base.json" 2>&1); then
    echo "Expected DIFF on doc lang mismatch by default, got: $out" >&2
    exit 1
fi
case "$out" in
    *"Locale mismatch"*) ;;
    *) echo "Expected Locale mismatch message, got: $out" >&2; exit 1 ;;
esac

out=$(node "$script" "$tmp/impl-en.json" "$tmp/base.json" --allow-doc-lang-mismatch)
case "$out" in
    "MATCH: 3 identical | 0 differing"*) ;;
    *) echo "Expected MATCH with --allow-doc-lang-mismatch, got: $out" >&2; exit 1 ;;
esac

echo "compare-specimens tests passed"
