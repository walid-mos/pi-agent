#!/bin/bash
# usage: call-api.sh METHOD PATH [curl args...]   (PATH is relative to https://discord.com/api/v10/)
# Reads DISCORD_ADMIN_BOT_TOKEN from Infisical (core:/tools/discord) in memory and passes
# "Authorization: Bot <token>" to curl through a file descriptor. The token is never printed or
# placed in a command argument. Prints "HTTP <code>" on stderr and exits non-zero for status >= 400.
set -euo pipefail
. "${INFISICAL_CORE_ENV:-$HOME/.config/infisical/core.env}"
if [ $# -lt 2 ]; then
  echo "usage: call-api.sh METHOD PATH [curl args...]" >&2
  exit 2
fi
export DISCORD_METHOD="$1" DISCORD_PATH="${2#/}"; shift 2
export DISCORD_EXTRA=""
if [ $# -gt 0 ]; then
  DISCORD_EXTRA="$(printf "%q " "$@")"
fi
exec infisical run --domain "$INFISICAL_DOMAIN" --projectId "$INFISICAL_CORE_ID" --env main --path /tools/discord --silent -- bash -c '
set -euo pipefail
tok="${DISCORD_ADMIN_BOT_TOKEN:-}"
unset DISCORD_ADMIN_BOT_TOKEN
[ -n "$tok" ] || { echo "DISCORD_ADMIN_BOT_TOKEN is missing from core:/tools/discord" >&2; exit 1; }
eval "extra=($DISCORD_EXTRA)"
curl -sS --fail-with-body -X "$DISCORD_METHOD" \
  -H @<(printf "Authorization: Bot %s\n" "$tok") \
  -w "%{stderr}HTTP %{http_code}\n" \
  ${extra[@]+"${extra[@]}"} \
  "https://discord.com/api/v10/$DISCORD_PATH"
'
