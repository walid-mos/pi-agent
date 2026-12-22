#!/bin/sh
# Compare the gateway's router groups and per-model context caps with policy.bend, then replay Pi's turns logged
# since providers.json last changed through the proven served_model(): a mismatch means Magpie does not behave as
# policy.bend models it.
set -eu
cd "$(dirname "$0")"

scratch=$(mktemp -d)
trap 'rm -rf "$scratch"' EXIT

caps=$(node --input-type=module -e '
  import policy from "./policy.mjs";
  const list = (l) => (l.$ === "Nil" ? [] : [l.head, ...list(l.tail)]);
  for (const m of list(policy.capped_models())) {
    const cap = policy.model_context_cap(m);
    if (cap) console.log(`${policy.ref_of(m)} ${cap}`);
  }
')

timeout 60 ssh -o BatchMode=yes magpie 'python3 -I -c "
import json, sys
d = json.load(open(\"/home/magpie/.config/magpie/providers.json\"))
retired = {\"read\", \"router-deepseek\", \"router-glm\", \"router-sol\", \"router-opus\", \"router-fable\"}
if remaining := retired.intersection(g[\"id\"] for g in d[\"groups\"]):
    raise SystemExit(f\"Retired groups still on the gateway: {sorted(remaining)}\")
ids = {g[\"id\"] for g in json.load(sys.stdin)}
print(json.dumps([g for g in d[\"groups\"] if g[\"id\"] in ids]))
"' < router.json > "$scratch/live.json"
node --input-type=module - "$scratch/live.json" router.json <<'EOF'
import fs from "node:fs";
const sorted = (x) => Array.isArray(x) ? x.map(sorted)
  : x && typeof x === "object" ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, sorted(x[k])])) : x;
const byId = (arr) => [...arr].sort((a, b) => a.id.localeCompare(b.id));
const [live, want] = process.argv.slice(2).map((f) => JSON.stringify(sorted(byId(JSON.parse(fs.readFileSync(f, "utf8")))), null, 1));
if (live !== want) {
  console.error("Router groups on the gateway differ from router.json.\n--- gateway\n" + live + "\n--- router.json\n" + want);
  process.exit(1);
}
console.log("Router groups on the gateway match router.json");
EOF

printf '%s\n' "$caps" | while read -r model want_cap; do
  [ -n "$model" ] || continue
  live_raw=$(timeout 30 ssh -n -o BatchMode=yes magpie "su - magpie -c '/home/magpie/.local/bin/magpie model context $model'" | awk 'NR==1 { print $1 }')
  live_cap=$(node -e '
    const s = process.argv[1].toLowerCase();
    const m = /^(\d+(?:\.\d+)?)([km])?$/.exec(s);
    if (!m) { console.log(s); process.exit(0); }
    const mult = m[2] === "m" ? 1e6 : m[2] === "k" ? 1e3 : 1;
    console.log(Math.round(Number(m[1]) * mult));
  ' "$live_raw")
  if [ "$live_cap" != "$want_cap" ]; then
    echo "$model context cap on gateway is $live_raw ($live_cap), expected $want_cap" >&2
    exit 1
  fi
  echo "$model context cap on the gateway matches policy.bend ($want_cap)"
done

timeout 180 ssh -o BatchMode=yes magpie 'python3 -I -c "
import datetime, glob, gzip, json, os
root = \"/home/magpie/.config/magpie\"
since = os.path.getmtime(root + \"/providers.json\")
since_iso = datetime.datetime.fromtimestamp(since, datetime.timezone.utc).strftime(\"%Y-%m-%dT%H:%M:%S\")
for p in sorted(glob.glob(root + \"/routing/*.jsonl*\")):
    if os.path.getmtime(p) < since:
        continue
    with (gzip.open if p.endswith(\".gz\") else open)(p, \"rt\") as f:
        for line in f:
            if not line.strip():
                continue
            d = json.loads(line)
            if d.get(\"model\") != \"group/router\" or d.get(\"agent\") != \"pi\" or d.get(\"time\", \"\") < since_iso:
                continue
            r = d.get(\"rule\") or {}
            a = d.get(\"affinity\") or {}
            u = (d.get(\"usage\") or [{}])[0]
            t = (d.get(\"tries\") or [{}])[-1]
            sent = \"%s/%s\" % (u[\"provider\"], u[\"model\"]) if u else \"%s/%s\" % (t.get(\"id\"), t.get(\"model\"))
            print(json.dumps({\"time\": d.get(\"time\"), \"session\": d.get(\"session\"), \"turn\": r.get(\"turn\"),
                \"use\": r.get(\"use\"), \"when\": r.get(\"when\"), \"tokens\": r.get(\"tokens\"), \"compact\": r.get(\"compact\"),
                \"effort\": d.get(\"effort\"), \"classified\": r.get(\"classified\"), \"tries\": len(d.get(\"tries\") or []),
                \"model\": sent, \"inside\": bool(a.get(\"within\") or r.get(\"held\")),
                \"capped\": [\"%s/%s\" % (x.get(\"provider\"), x.get(\"model\")) for x in d.get(\"left\") or [] if x.get(\"capped\")]}))
print(json.dumps({\"since\": since_iso}))
"' > "$scratch/turns.jsonl"
node replay.mjs < "$scratch/turns.jsonl"
