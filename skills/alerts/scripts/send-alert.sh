#!/bin/bash
# usage: send-alert.sh [--severity info|success|warning|error] [--source <name>] [--prompt <text>] [--action-url <https-url>] [--action-label <text>] [--] <subject> [body|-]
# Sends a branded HTML + plain-text alert email to the user through Resend using the React Email template in
# ../assets/email-template and @nextnode-solutions/email-manager.
# If [body] is omitted or "-", the body is read from stdin.
# Reads RESEND_API_KEY, MAIL_FROM, MAIL_TO and optional ALERT_LOGO_URL from Infisical (core:/tools/alerts, env main)
# using the user's CLI session. Only the sending Node child receives those variables.
# Prints nothing on success. Exits non-zero with a message on stderr on any error.
# Needs: bash, infisical (logged in as the user), node.
set -euo pipefail

die() { printf 'send-alert.sh: %s\n' "$*" >&2; exit 1; }
usage() {
  printf 'usage: send-alert.sh [--severity info|success|warning|error] [--source <name>] [--prompt <text>] [--action-url <url>] [--action-label <text>] [--] <subject> [body|-]\n' >&2
  exit 2
}

severity="info" # default status tone when caller does not classify the alert
source_name=""  # optional metadata label identifying the watcher or script that sent the alert
prompt_text=""  # optional explicit agent prompt; otherwise a --- block inside body is rendered as the prompt
action_url=""   # optional https:// link for a primary CTA button
action_label="" # optional label for the CTA button

while [ $# -gt 0 ]; do
  case "$1" in
    --severity)
      [ $# -ge 2 ] || usage
      severity=$2
      shift 2
      ;;
    --source)
      [ $# -ge 2 ] || usage
      source_name=$2
      shift 2
      ;;
    --prompt)
      [ $# -ge 2 ] || usage
      prompt_text=$2
      shift 2
      ;;
    --action-url)
      [ $# -ge 2 ] || usage
      action_url=$2
      shift 2
      ;;
    --action-label)
      [ $# -ge 2 ] || usage
      action_label=$2
      shift 2
      ;;
    --help | -h)
      usage
      ;;
    --)
      shift
      break
      ;;
    -*)
      die "unknown option '$1'"
      ;;
    *)
      break
      ;;
  esac
done

case "$severity" in
  info | success | warning | error) ;;
  *) die "invalid severity '$severity': expected info, success, warning or error" ;;
esac

[ $# -ge 1 ] && [ $# -le 2 ] || usage

subject=$1
printf '%s' "$subject" | grep -q '[^[:space:]]' || die "subject must not be blank"

if [ $# -eq 2 ] && [ "$2" != "-" ]; then
  body=$2
else
  body=$(cat)
fi
printf '%s' "$body" | grep -q '[^[:space:]]' || die "body must not be blank"

for cmd in infisical node; do
  command -v "$cmd" >/dev/null 2>&1 || die "$cmd is not in PATH (add /opt/homebrew/bin for LaunchAgents)"
done

script_dir=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
template_dir="${script_dir}/../assets/email-template"
entry="${template_dir}/dist/send.mjs"
[ -d "${template_dir}/node_modules" ] && [ -f "$entry" ] ||
  die "email template is not installed/built at ${template_dir}; run 'chezmoi apply' or 'pnpm --dir ${template_dir} install --frozen-lockfile && pnpm --dir ${template_dir} build'"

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

# Body travels on stdin via printf (no shell expansion, no temp file); metadata via env.
printf '%s' "$body" |
  ALERT_SUBJECT="$subject" \
  ALERT_SEVERITY="$severity" \
  ALERT_SOURCE="$source_name" \
  ALERT_PROMPT="$prompt_text" \
  ALERT_ACTION_URL="$action_url" \
  ALERT_ACTION_LABEL="$action_label" \
  infisical run "${infisical_args[@]}" -- node "$entry"
