#!/bin/bash
# usage: call-api.sh METHOD PATH [curl args...]   (PATH is relative to https://api.tailscale.com/api/v2/)
# The OAuth client secret is read from Infisical (core:/tools/tailscale) and stays in memory;
# the access token reaches curl through a file descriptor. Neither is ever printed or passed as an argument.
# The HTTP status is printed on stderr ("HTTP 200"); curl exits non-zero (22) for any status >= 400, body still printed.
# Responses that contain credentials (POST tailnet/-/keys) must go to a file: "-o FILE" is required for them.
# ACL writes (POST/PUT */acl) require --data-binary @FILE, an If-Match header, and refuse new tagOwners entries
# unless TAILSCALE_ALLOW_NEW_TAGS lists the exact user-approved tag name(s).
set -euo pipefail
. "${INFISICAL_CORE_ENV:-$HOME/.config/infisical/core.env}"
export TS_METHOD="$(printf "%s" "$1" | tr '[:lower:]' '[:upper:]')" TS_PATH="$2"; shift 2
ts_path_clean="${TS_PATH%%\?*}"
ts_path_clean="${ts_path_clean%/}"
if [ "$TS_METHOD" = POST ] && [[ "$ts_path_clean" == */keys ]] && [[ " $* " != *" -o "* ]]; then
  echo "refusing POST $TS_PATH without -o FILE: the response contains a credential" >&2; exit 2
fi
export TS_ACL_FILE=""
export TS_ACL_PATH=""
if [[ "$ts_path_clean" == */acl ]]; then
  for a in "$@"; do
    case "$a" in
      -X|--request|-X*|--request=*|-K|--config|-K*|--config=*)
        echo "refusing $TS_METHOD $TS_PATH with $a: pass the HTTP method as argument 1 and arguments inline" >&2; exit 2
        ;;
    esac
  done
fi
if { [ "$TS_METHOD" = POST ] || [ "$TS_METHOD" = PUT ]; } && [[ "$ts_path_clean" == */acl ]]; then
  acl_file=""
  has_if_match=0
  args=("$@")
  i=0
  while [ "$i" -lt "${#args[@]}" ]; do
    a="${args[$i]}"
    case "$a" in
      --data-binary)
        i=$((i + 1))
        [ "$i" -lt "${#args[@]}" ] || { echo "refusing $TS_METHOD $TS_PATH: --data-binary requires @FILE" >&2; exit 2; }
        val="${args[$i]}"
        [ -z "$acl_file" ] || { echo "refusing $TS_METHOD $TS_PATH: multiple --data-binary arguments" >&2; exit 2; }
        [[ "$val" == @* && "$val" != "@-" ]] || { echo "refusing $TS_METHOD $TS_PATH: --data-binary must point to a local @FILE" >&2; exit 2; }
        acl_file="${val#@}"
        ;;
      --data-binary=*)
        val="${a#--data-binary=}"
        [ -z "$acl_file" ] || { echo "refusing $TS_METHOD $TS_PATH: multiple --data-binary arguments" >&2; exit 2; }
        [[ "$val" == @* && "$val" != "@-" ]] || { echo "refusing $TS_METHOD $TS_PATH: --data-binary must point to a local @FILE" >&2; exit 2; }
        acl_file="${val#@}"
        ;;
      -d|--data|--data-raw|--data-ascii|--data-urlencode|-T|--upload-file|--json|-F|--form|-d*|--data=*|--data-raw=*|--data-ascii=*|--data-urlencode=*|--upload-file=*|--json=*|--form=*)
        echo "refusing $TS_METHOD $TS_PATH with $a: use --data-binary @FILE so HuJSON comments and tag checks stay intact" >&2; exit 2
        ;;
      -H|--header)
        i=$((i + 1))
        if [ "$i" -lt "${#args[@]}" ]; then
          hdr="$(printf "%s" "${args[$i]}" | tr '[:upper:]' '[:lower:]')"
          if [[ "$hdr" == if-match:* ]]; then
            hdr_val="${hdr#if-match:}"; hdr_val="${hdr_val// /}"
            [ -n "$hdr_val" ] && has_if_match=1
          fi
        fi
        ;;
      -H*|--header=*)
        val="${a#-H}"
        [[ "$a" == --header=* ]] && val="${a#--header=}"
        hdr="$(printf "%s" "$val" | tr '[:upper:]' '[:lower:]')"
        if [[ "$hdr" == if-match:* ]]; then
          hdr_val="${hdr#if-match:}"; hdr_val="${hdr_val// /}"
          [ -n "$hdr_val" ] && has_if_match=1
        fi
        ;;
    esac
    i=$((i + 1))
  done
  [ -n "$acl_file" ] && [ -f "$acl_file" ] && [ -r "$acl_file" ] || {
    echo "refusing $TS_METHOD $TS_PATH: require --data-binary @FILE pointing to a readable local policy file" >&2; exit 2
  }
  [ "$has_if_match" -eq 1 ] || {
    echo "refusing $TS_METHOD $TS_PATH without an If-Match header: fetch the current ACL ETag first" >&2; exit 2
  }
  TS_ACL_FILE="$acl_file"
  TS_ACL_PATH="$ts_path_clean"
fi
export TS_EXTRA=""; if [ $# -gt 0 ]; then TS_EXTRA="$(printf "%q " "$@")"; fi
exec infisical run --domain "$INFISICAL_DOMAIN" --projectId "$INFISICAL_CORE_ID" --env main --path /tools/tailscale --silent -- bash -c '
set -euo pipefail
s="$TAILSCALE_ADMIN_OAUTH_CLIENT_SECRET"; unset TAILSCALE_ADMIN_OAUTH_CLIENT_SECRET
id="${s#tskey-client-}"; id="${id%%-*}"
tok=$(printf "client_id=%s&client_secret=%s&grant_type=client_credentials" "$id" "$s" \
  | curl -fsS https://api.tailscale.com/api/v2/oauth/token -d @- | jq -r ".access_token // empty")
unset s
[ -n "$tok" ] || { echo "could not get a Tailscale access token" >&2; exit 1; }
if [ -n "$TS_ACL_FILE" ]; then
  live_file=$(mktemp)
  trap '\''rm -f "$live_file"'\'' EXIT
  curl -fsS -H @<(printf "Authorization: Bearer %s\n" "$tok") -o "$live_file" "https://api.tailscale.com/api/v2/$TS_ACL_PATH"
  python3 - "$live_file" "$TS_ACL_FILE" <<'\''PY'\''
import json, os, re, sys
from pathlib import Path

def parse_hujson(text: str, label: str) -> dict:
    no_comments = re.sub(r'\''("(?:\\.|[^"\\])*")|//[^\n]*|/\*.*?\*/'\'', lambda m: m.group(1) or "", text, flags=re.S)
    clean = re.sub(r'\''("(?:\\.|[^"\\])*")|,(\s*[}\]])'\'', lambda m: m.group(1) or m.group(2), no_comments)
    try:
        data = json.loads(clean)
    except Exception as exc:
        sys.stderr.write(f"refusing ACL write: could not parse {label} as HuJSON: {exc}\n")
        sys.exit(2)
    if not isinstance(data, dict):
        sys.stderr.write(f"refusing ACL write: {label} root must be a JSON object\n")
        sys.exit(2)
    return data

live = parse_hujson(Path(sys.argv[1]).read_text(), "live ACL")
cand = parse_hujson(Path(sys.argv[2]).read_text(), sys.argv[2])
live_owners = live.get("tagOwners") or {}
cand_owners = cand.get("tagOwners") or {}
if not isinstance(live_owners, dict) or not isinstance(cand_owners, dict):
    sys.stderr.write("refusing ACL write: tagOwners must be a JSON object\n")
    sys.exit(2)
live_tags = set(live_owners.keys())
cand_tags = set(cand_owners.keys())
added = sorted(cand_tags - live_tags)
if added:
    approved = {t.strip() for t in os.environ.get("TAILSCALE_ALLOW_NEW_TAGS", "").split(",") if t.strip()}
    unapproved = [t for t in added if t not in approved]
    if unapproved:
        tag_list = ",".join(unapproved)
        sys.stderr.write(
            f"refusing ACL write: adds new tag(s): {tag_list}\n"
            "The tag set is closed to existing roles. Reuse an existing role tag instead "
            "(for a restricted service, use tag:services with a non-443 tailscale serve port and a host+port rule).\n"
            "Do not create a tag on your own. Only after the user explicitly approves the exact tag name(s) "
            f"in this conversation, re-run with TAILSCALE_ALLOW_NEW_TAGS={tag_list}.\n"
        )
        sys.exit(2)
PY
fi
eval "extra=($TS_EXTRA)"
curl -sS --fail-with-body -X "$TS_METHOD" -H @<(printf "Authorization: Bearer %s\n" "$tok") -w "%{stderr}HTTP %{http_code}\n" \
  ${extra[@]+"${extra[@]}"} "https://api.tailscale.com/api/v2/$TS_PATH"
'
