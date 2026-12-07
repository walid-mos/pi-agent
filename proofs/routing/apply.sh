#!/bin/sh
# Replace the router, its model groups, and the per-model context caps on the gateway in one verified run.
set -eu
cd "$(dirname "$0")"
sh ./check-policy.sh

caps=$(node --input-type=module -e '
  import policy from "./policy.mjs";
  const list = (l) => (l.$ === "Nil" ? [] : [l.head, ...list(l.tail)]);
  for (const m of list(policy.capped_models())) {
    const cap = policy.model_context_cap(m);
    if (cap) console.log(`${policy.ref_of(m)} ${cap}`);
  }
')

timeout 60 ssh -o BatchMode=yes magpie 'python3 -I -c '\''
import json, os, pathlib, stat, sys, tempfile

config = pathlib.Path("/home/magpie/.config/magpie/providers.json")
retired = {"read", "router-deepseek", "router-glm", "router-sol", "router-opus", "router-fable"}
groups = {g["id"]: g for g in json.load(sys.stdin)}
with config.open("rb") as source:
    original = source.read()
    metadata = os.fstat(source.fileno())
settings = json.loads(original)
if "router" not in groups or sum(g["id"] == "router" for g in settings["groups"]) != 1:
    sys.exit("Expected one existing group/router")

def references(value):
    if isinstance(value, str):
        return {v for v in value.split(",") if v.strip().removeprefix("group/") in retired and v.strip().startswith("group/")}
    if isinstance(value, list):
        return set().union(*(references(v) for v in value))
    if isinstance(value, dict):
        return references(list(value.values()))
    return set()

settings["groups"] = [g for g in settings["groups"] if g["id"] not in retired and g["id"] not in groups] + list(groups.values())
if dangling := references(settings):
    sys.exit(f"Retired groups are still referenced: {sorted(dangling)}")
if settings == json.loads(original):
    sys.exit(0)

def write_private(directory, prefix, contents):
    with tempfile.NamedTemporaryFile(dir=directory, prefix=prefix, delete=False) as file:
        os.fchown(file.fileno(), metadata.st_uid, metadata.st_gid)
        os.fchmod(file.fileno(), stat.S_IMODE(metadata.st_mode))
        file.write(contents)
        file.flush()
        os.fsync(file.fileno())
        return pathlib.Path(file.name)

backup = write_private(config.parent / "backups", "providers.json.before-router-", original)
if backup.read_bytes() != original:
    sys.exit("Could not verify the backup")
replacement = write_private(config.parent, ".providers.router-", (json.dumps(settings, ensure_ascii=False, indent=2) + "\n").encode())
try:
    if config.read_bytes() != original:
        sys.exit("providers.json changed concurrently")
    replacement.replace(config)
finally:
    replacement.unlink(missing_ok=True)
print(f"Previous configuration saved to {backup}")
'\''' < router.json

# Clear any legacy provider-wide inco/* cap so per-model caps from policy.bend are the sole source of truth.
if timeout 30 ssh -n -o BatchMode=yes magpie "su - magpie -c '/home/magpie/.local/bin/magpie model specs'" | grep -q '^[[:space:]]*inco/\*[[:space:]]'; then
  timeout 60 ssh -n -o BatchMode=yes magpie "su - magpie -c \"/home/magpie/.local/bin/magpie model context 'inco/*' --reset\""
fi
printf '%s\n' "$caps" | while read -r model cap; do
  [ -n "$model" ] || continue
  timeout 60 ssh -n -o BatchMode=yes magpie "su - magpie -c \"/home/magpie/.local/bin/magpie model context '$model' $cap\""
done
