#!/bin/bash
# usage: send-alert.sh <subject> [body|-]
# Sends a plain-text alert email to the user through Resend.
# If [body] is omitted or "-", the body is read from stdin.
# Reads RESEND_API_KEY, MAIL_FROM and MAIL_TO from Infisical (core:/tools/alerts, env main) using the user's CLI
# session. Only the sending child receives those variables, and the API key reaches curl via process substitution
# (a file descriptor, never argv and never a temporary file on disk).
# Prints nothing on success. Exits non-zero with a message on stderr on any error.
# Needs: bash, infisical (logged in as the user), jq, curl.
set -euo pipefail

die() { printf 'send-alert.sh: %s\n' "$*" >&2; exit 1; }

RETRY_COUNT=5    # absorbs brief network/DNS blips right after a Mac wakes from sleep
RETRY_DELAY_S=10 # seconds between retries; total retry window stays under a minute
MAX_TIME_S=60    # per-attempt timeout so a stalled connection cannot hang a scheduled job

# Internal mode run under `infisical run`: the only process that sees the Resend secret.
if [ "${ALERT_INTERNAL_SEND:-}" = "1" ]; then
  key="${RESEND_API_KEY:-}"
  from="${MAIL_FROM:-}"
  to="${MAIL_TO:-}"
  unset RESEND_API_KEY MAIL_FROM MAIL_TO ALERT_INTERNAL_SEND

  [ -n "$key" ] && [ -n "$from" ] && [ -n "$to" ] ||
    die "core:/tools/alerts must define RESEND_API_KEY, MAIL_FROM and MAIL_TO"

  if ! resp=$(
    jq -Rs --arg from "$from" --arg to "$to" --arg subject "$ALERT_SUBJECT" \
      '{from: $from, to: [$to], subject: $subject, text: .}' |
      curl -sS --fail-with-body \
        --retry "$RETRY_COUNT" --retry-all-errors --retry-delay "$RETRY_DELAY_S" \
        --max-time "$MAX_TIME_S" \
        -w '\nHTTP %{http_code}' \
        -H 'Content-Type: application/json' \
        -H @<(printf 'Authorization: Bearer %s\n' "$key") \
        --data-binary @- https://api.resend.com/emails
  ); then
    unset key
    die "Resend request failed: $resp"
  fi
  unset key
  exit 0
fi

if [ $# -lt 1 ] || [ $# -gt 2 ]; then
  printf 'usage: send-alert.sh <subject> [body|-]\n' >&2
  exit 2
fi

subject=$1
printf '%s' "$subject" | grep -q '[^[:space:]]' || die "subject must not be blank"

if [ $# -eq 2 ] && [ "$2" != "-" ]; then
  body=$2
else
  body=$(cat)
fi
printf '%s' "$body" | grep -q '[^[:space:]]' || die "body must not be blank"

for cmd in infisical jq curl; do
  command -v "$cmd" >/dev/null 2>&1 || die "$cmd is not in PATH (add /opt/homebrew/bin for LaunchAgents)"
done

core="${INFISICAL_CORE_ENV:-$HOME/.config/infisical/core.env}"
[ -f "$core" ] || die "$core is missing: cannot locate the Infisical instance"
# shellcheck source=/dev/null
. "$core"
[ -n "${INFISICAL_DOMAIN:-}" ] && [ -n "${INFISICAL_CORE_ID:-}" ] ||
  die "$core must define INFISICAL_DOMAIN and INFISICAL_CORE_ID"

infisical_args=(
  --domain "$INFISICAL_DOMAIN"
  --projectId "$INFISICAL_CORE_ID"
  --env main
  --path /tools/alerts
  --silent
  --log-level error
)
if [ -n "${INFISICAL_PROFILE:-}" ]; then
  infisical_args+=(--profile "$INFISICAL_PROFILE")
fi

# `infisical run` without a session opens the browser to log in and waits there, which a scheduled job cannot answer.
# `infisical login status` only reports, so it is asked first (INFISICAL_PROFILE, when set, selects its profile too).
infisical login status --domain "$INFISICAL_DOMAIN" --json 2>/dev/null |
  jq -e '.sessions | any(.status == "authenticated")' >/dev/null 2>&1 ||
  die "the Infisical CLI holds no session on this Mac: run \`infisical login\` there"

# Body travels on stdin via printf (no shell expansion, no temp file); subject via env.
printf '%s' "$body" |
  ALERT_INTERNAL_SEND=1 \
  ALERT_SUBJECT="$subject" \
  infisical run "${infisical_args[@]}" -- bash "$0"
