#!/bin/bash
# usage: call-api.sh [--vault SLUG [--env ENV] [--path FOLDER]] METHOD PATH [curl args...]
# PATH is relative to https://api.hetzner.cloud/v1/.
# Reads HETZNER_API_TOKEN from Infisical (default: core:/tools/hetzner, env main) in memory
# and passes "Authorization: Bearer <token>" to curl through a file descriptor.
# Prints "HTTP <code>" on stderr and exits non-zero (curl 22) for status >= 400 while keeping the body.
# Endpoints whose responses can contain passwords require "-o FILE".
set -euo pipefail

# Cloud servers, firewalls, volumes, networks, IPs and SSH keys use api.hetzner.cloud/v1
# (Storage Boxes live on api.hetzner.com/v1 and stay with the backups skill).
HETZNER_CLOUD_BASE="https://api.hetzner.cloud/v1"
DEFAULT_VAULT="core"                # default personal/homelab Hetzner Cloud token lives in core
DEFAULT_ENV="main"                  # standard environment slug for shared tool and platform vaults
DEFAULT_CORE_PATH="/tools/hetzner"  # tool token folder in core
DEFAULT_PROJECT_PATH="/"            # project vaults keep secrets at the root per the infisical skill

die() { echo "call-api.sh: $*" >&2; exit 1; }
usage() {
  echo "usage: call-api.sh [--vault SLUG [--env ENV] [--path FOLDER]] METHOD PATH [curl args...]" >&2
  exit 2
}

vault="$DEFAULT_VAULT"
env_slug="$DEFAULT_ENV"
folder=""

while [ $# -gt 0 ]; do
  case "$1" in
    --vault) [ $# -ge 2 ] || usage; vault="$2"; shift 2 ;;
    --env)   [ $# -ge 2 ] || usage; env_slug="$2"; shift 2 ;;
    --path)  [ $# -ge 2 ] || usage; folder="$2"; shift 2 ;;
    --)      shift; break ;;
    -*)      usage ;;
    *)       break ;;
  esac
done

[ $# -ge 2 ] || usage
method=$(printf '%s' "$1" | tr '[:lower:]' '[:upper:]')
path="${2#/}"
shift 2

if [ -z "$folder" ]; then
  if [ "$vault" = "$DEFAULT_VAULT" ]; then
    folder="$DEFAULT_CORE_PATH"
  else
    folder="$DEFAULT_PROJECT_PATH"
  fi
fi
case "$folder" in /*) ;; *) die "--path must be absolute, got '$folder'" ;; esac

# Refuse endpoints that can return root_password or console password unless written to a file.
clean_path="${path%%\?*}"
clean_path="${clean_path%/}"
needs_file=0
if [ "$method" = "POST" ]; then
  case "$clean_path" in
    servers|servers/*/actions/reset_password|servers/*/actions/request_console) needs_file=1 ;;
  esac
fi
if [ "$needs_file" -eq 1 ]; then
  has_output=0
  for arg in "$@"; do
    case "$arg" in
      -o|--output|-o*|--output=*) has_output=1 ;;
    esac
  done
  if [ "$has_output" -eq 0 ]; then
    echo "call-api.sh: refusing POST $clean_path without -o FILE: the response may contain a password" >&2
    exit 2
  fi
fi

core="${INFISICAL_CORE_ENV:-$HOME/.config/infisical/core.env}"
[ -f "$core" ] || die "$core is missing: cannot locate Infisical"
. "$core"

if [ "$vault" = "$DEFAULT_VAULT" ]; then
  project_id="$INFISICAL_CORE_ID"
else
  project_id=$(infisical sm projects list --domain "$INFISICAL_DOMAIN" -o json --silent \
    | jq -r --arg s "$vault" '.[] | select(.slug == $s) | .id') \
    || die "cannot list Infisical vaults (expired session or tailnet down)"
  [ -n "$project_id" ] || die "no Infisical vault with slug '$vault'"
  [ "$(printf '%s\n' "$project_id" | wc -l)" -eq 1 ] || die "multiple Infisical vaults match slug '$vault'"
fi

export HZ_METHOD="$method" HZ_PATH="$path" HZ_BASE="$HETZNER_CLOUD_BASE" HZ_VAULT="$vault" HZ_FOLDER="$folder"
export HZ_EXTRA=""
if [ $# -gt 0 ]; then
  HZ_EXTRA="$(printf "%q " "$@")"
fi

exec infisical run --domain "$INFISICAL_DOMAIN" --projectId "$project_id" --env "$env_slug" --path "$folder" \
  --silent --log-level error -- bash -c '
set -euo pipefail
tok="${HETZNER_API_TOKEN:-}"
unset HETZNER_API_TOKEN
[ -n "$tok" ] || { echo "call-api.sh: HETZNER_API_TOKEN is empty in $HZ_VAULT:$HZ_FOLDER" >&2; exit 1; }
eval "extra=($HZ_EXTRA)"
curl -sS --fail-with-body -X "$HZ_METHOD" \
  -H @<(printf "Authorization: Bearer %s\n" "$tok") \
  -w "%{stderr}HTTP %{http_code}\n" \
  ${extra[@]+"${extra[@]}"} \
  "$HZ_BASE/$HZ_PATH"
'
