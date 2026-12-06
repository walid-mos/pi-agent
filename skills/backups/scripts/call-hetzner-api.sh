#!/bin/bash
# usage: call-hetzner-api.sh METHOD PATH [curl args...]   (PATH is relative to https://api.hetzner.com/v1/)
# Reads HETZNER_API_TOKEN from Infisical (core:/tools/hetzner) in memory and passes the Bearer header through
# a file descriptor so the token never appears on screen, in logs, or in argv.
# Prints "HTTP <code>" on stderr and exits non-zero (curl 22) for any status >= 400 while still printing the body.
set -euo pipefail
. "${INFISICAL_CORE_ENV:-$HOME/.config/infisical/core.env}"

# Storage Boxes live on the unified Hetzner API (not api.hetzner.cloud).
HETZNER_API_BASE="https://api.hetzner.com/v1"

if [ $# -lt 2 ]; then
  echo "usage: call-hetzner-api.sh METHOD PATH [curl args...]" >&2
  exit 2
fi

export HZ_METHOD="$1" HZ_PATH="${2#/}" HZ_BASE="$HETZNER_API_BASE"
shift 2
export HZ_EXTRA=""
if [ $# -gt 0 ]; then
  HZ_EXTRA="$(printf "%q " "$@")"
fi

exec infisical run --domain "$INFISICAL_DOMAIN" --projectId "$INFISICAL_CORE_ID" --env main --path /tools/hetzner --silent -- bash -c '
set -euo pipefail
tok="${HETZNER_API_TOKEN:-}"
unset HETZNER_API_TOKEN
[ -n "$tok" ] || { echo "HETZNER_API_TOKEN is empty in core:/tools/hetzner" >&2; exit 1; }
eval "extra=($HZ_EXTRA)"
curl -sS --fail-with-body -X "$HZ_METHOD" \
  -H @<(printf "Authorization: Bearer %s\n" "$tok") \
  -w "%{stderr}HTTP %{http_code}\n" \
  ${extra[@]+"${extra[@]}"} \
  "$HZ_BASE/$HZ_PATH"
'
