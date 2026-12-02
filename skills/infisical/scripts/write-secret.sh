#!/bin/bash
# Read the value on stdin. Exit codes identify the stage without exposing CLI output.
set -euo pipefail
exec >/dev/null 2>&1
umask 077
ulimit -c 0
[[ $# -eq 5 && ( "$1" == create || "$1" == update ) ]] || exit 2

config="$HOME/.config/infisical/core.env"
[[ -f "$config" ]] || exit 2
. "$config"
[[ "${INFISICAL_DOMAIN:-}" == https://* ]] || exit 2
for executable in infisical jq shasum; do
  command -v "$executable" >/dev/null || exit 2
done

operation=$1
project=$2
environment=$3
folder=$4
name=$5
file=$(mktemp "${TMPDIR:-/tmp}/pi-secret.XXXXXXXX") || exit 2
cleanup() {
  if [[ "$(uname -s)" == Darwin ]]; then
    rm -P -f -- "$file" || exit 5
  else
    shred -u -- "$file" || exit 5
  fi
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
cat > "$file" || exit 2
[[ -s "$file" ]] || exit 2

args=(--domain "$INFISICAL_DOMAIN" --projectId "$project" --env "$environment" --path "$folder" --silent)
if [[ -n "${INFISICAL_PROFILE:-}" ]]; then
  args+=(--profile "$INFISICAL_PROFILE")
fi
infisical sm secrets "$operation" "${args[@]}" --type shared "$name=@$file" || exit 3

expected=$(shasum -a 256 < "$file") || exit 4
actual=$(infisical sm secrets get "$name" "${args[@]}" --include-imports=false --expand=false --secret-overriding=false -o json |
  jq -je --arg name "$name" '[.[] | select(.secretKey == $name) | .secretValue] |
    if length == 1 and (.[0] | type) == "string" then .[0] else error("unexpected secret response") end' |
  shasum -a 256) || exit 4
[[ "$actual" == "$expected" ]] || exit 4
