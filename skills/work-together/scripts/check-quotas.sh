#!/bin/sh
# check-quotas.sh : print each Magpie subscription's used % against its reset-window elapsed %, sorted by slack.
# Tools: ssh, python3. Exit status: 0 = printed quotas, 1 = failed to reach or parse Magpie.
set -eu

# SSH host alias and remote Magpie CLI path shared by this harness (see ~/.pi/agent/proofs/routing).
MAGPIE_HOST="magpie"
MAGPIE_CLI="/home/magpie/.local/bin/magpie"
# Bound SSH so a dead gateway fails fast instead of stalling colleague selection.
SSH_TIMEOUT=15

raw=$(ssh -o BatchMode=yes -o ConnectTimeout="$SSH_TIMEOUT" "$MAGPIE_HOST" \
  "su -s /bin/bash magpie -c \"$MAGPIE_CLI quota --json\"") || {
  echo "check-quotas.sh: could not read quotas from $MAGPIE_HOST over SSH. Verify Tailscale/SSH access to $MAGPIE_HOST and retry." >&2
  exit 1
}

printf '%s' "$raw" | python3 -c '
import datetime as dt
import json
import re
import sys

# Default window lengths when holds.since is absent from a window entry.
FALLBACK_HOURS = {"h": 1.0, "hour": 1.0, "hours": 1.0, "d": 24.0, "day": 24.0, "days": 24.0}
SECONDS_PER_HOUR = 3600.0
HOURS_PER_DAY = 24

def parse_iso(ts):
    if not ts:
        return None
    ts = re.sub(r"(\.\d{6})\d+", r"\1", ts).replace("Z", "+00:00")
    return dt.datetime.fromisoformat(ts)

def fmt_remaining(sec):
    if sec <= 0:
        return "now"
    hours = int(sec // SECONDS_PER_HOUR)
    days, rem_h = divmod(hours, HOURS_PER_DAY)
    return f"{days}d{rem_h:02d}h" if days else f"{rem_h}h"

def window_duration_seconds(w, reset_dt):
    since_dt = parse_iso((w.get("holds") or {}).get("since"))
    if since_dt and reset_dt and reset_dt > since_dt:
        return (reset_dt - since_dt).total_seconds()
    m = re.search(r"(\d+)\s*(hours?|days?|h|d)\b", w.get("name", ""), re.I)
    if m:
        return int(m.group(1)) * FALLBACK_HOURS[m.group(2).lower()] * SECONDS_PER_HOUR
    return None

try:
    accounts = json.load(sys.stdin)
except Exception as err:
    sys.stderr.write(f"check-quotas.sh: invalid JSON from magpie quota ({err}). Run magpie quota on the gateway to inspect.\n")
    sys.exit(1)

if not isinstance(accounts, list) or not accounts:
    sys.stderr.write("check-quotas.sh: magpie quota returned no subscription accounts.\n")
    sys.exit(1)

now = dt.datetime.now(dt.timezone.utc)
rows = []

for acc in accounts:
    if acc.get("kind") != "subscription":
        continue
    provider = acc.get("provider", "unknown")
    label = acc.get("alias") or acc.get("plan") or provider
    resets = acc.get("resets") or {}
    reset_note = ""
    if resets.get("count"):
        count = resets["count"]
        until = (resets.get("until") or "")[:10]
        noun = "credit" if count == 1 else "credits"
        reset_note = f"; +{count} reset {noun}" + (f" until {until}" if until else "")

    for w in acc.get("windows") or []:
        if w.get("aside") or w.get("text"):
            continue
        used = w.get("used")
        remaining = w.get("remaining")
        reset_dt = parse_iso(w.get("resetsAt"))
        if used is None or reset_dt is None:
            continue
        dur = window_duration_seconds(w, reset_dt)
        rem_sec = max(0.0, (reset_dt - now).total_seconds())
        if dur and dur > 0:
            elapsed_pct = max(0.0, min(100.0, ((dur - rem_sec) / dur) * 100.0))
            slack = round(elapsed_pct - used)
            pace = f"elapsed {round(elapsed_pct)}%, slack {slack:+d}%"
        else:
            slack = 0
            pace = "window unknown"
        rem_str = f"{remaining}% left" if remaining is not None else f"{100 - used}% left"
        w_name = w.get("name", "window")
        rows.append((
            -slack,
            f"{provider}/{label} [{w_name}]: used {used}% vs {pace} ({rem_str}, resets in {fmt_remaining(rem_sec)}{reset_note})",
        ))

if not rows:
    sys.stderr.write("check-quotas.sh: no active subscription windows found in magpie quota output.\n")
    sys.exit(1)

rows.sort(key=lambda r: r[0])
for _, line in rows:
    print(line)
'
