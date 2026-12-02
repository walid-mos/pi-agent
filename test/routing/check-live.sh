#!/bin/sh
# Compare the router and its model groups with router.json, then replay Pi's turns logged since
# providers.json last changed through the proven route(): a mismatch means Magpie does not behave as policy.bend
# models it.
set -eu
cd "$(dirname "$0")"

scratch=$(mktemp -d)
trap 'rm -rf "$scratch"' EXIT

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
const [live, want] = process.argv.slice(2).map((f) => JSON.stringify(sorted(JSON.parse(fs.readFileSync(f, "utf8"))), null, 1));
if (live !== want) {
  console.error("Router groups on the gateway differ from router.json.\n--- gateway\n" + live + "\n--- router.json\n" + want);
  process.exit(1);
}
console.log("Router groups on the gateway match router.json");
EOF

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
            u = (d.get(\"usage\") or [{}])[0]
            print(json.dumps({\"time\": d.get(\"time\"), \"session\": d.get(\"session\"), \"turn\": r.get(\"turn\"),
                \"use\": r.get(\"use\"), \"when\": r.get(\"when\"), \"tokens\": r.get(\"tokens\"), \"compact\": r.get(\"compact\"),
                \"classified\": r.get(\"classified\"), \"tries\": len(d.get(\"tries\") or []),
                \"model\": \"%s/%s\" % (u.get(\"provider\"), u.get(\"model\"))}))
print(json.dumps({\"since\": since_iso}))
"' > "$scratch/turns.jsonl"
node replay.mjs < "$scratch/turns.jsonl"
