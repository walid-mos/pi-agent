#!/bin/bash
# Lists keys from one vault folder without returning secret values to the caller.
set -euo pipefail

if [ "$#" -ne 3 ] || [[ "$3" != /* ]]; then
  printf 'Usage: list-secret-names.sh VAULT ENV /FOLDER\n' >&2
  exit 2
fi

core_config="$HOME/.config/infisical/core.env"
if [ ! -f "$core_config" ]; then
  printf 'list-secret-names.sh: missing %s\n' "$core_config" >&2
  exit 1
fi
. "$core_config"

vault_id=$(infisical sm projects list --domain "$INFISICAL_DOMAIN" -o json --silent |
  jq -er --arg vault "$1" '[.[] | select(.name == $vault) | .id] |
    if length == 1 then .[0] else error("vault name must match exactly one project") end')

infisical sm secrets get --domain "$INFISICAL_DOMAIN" --projectId "$vault_id" --env "$2" --path "$3" \
  --include-imports=false --expand=false -o json --silent |
  jq -r 'if . == null then [] else . end | map(.secretKey) |
    if all(.[]; type == "string") then sort | unique | .[] else error("unexpected secret metadata format") end'
