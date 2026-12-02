#!/bin/bash
# Lists keys from one vault folder without returning secret values to the caller.
# SLUG is the vault's slug, never its name: a name is a label the user may rename at any time.
set -euo pipefail

if [ "$#" -ne 3 ] || [[ "$3" != /* ]]; then
  printf 'Usage: list-secret-names.sh SLUG ENV /FOLDER\n' >&2
  exit 2
fi

core_config="$HOME/.config/infisical/core.env"
if [ ! -f "$core_config" ]; then
  printf 'list-secret-names.sh: missing %s\n' "$core_config" >&2
  exit 1
fi
. "$core_config"

vault_id=$(infisical sm projects list --domain "$INFISICAL_DOMAIN" -o json --silent |
  jq -er --arg vault "$1" '[.[] | select(.slug == $vault) | .id] |
    if length == 1 then .[0] else error("vault slug must match exactly one project") end')

# Request empty assignments from Infisical. Buffer the names until the CLI and format checks both succeed.
if ! names=$(infisical sm secrets generate-example-env --domain "$INFISICAL_DOMAIN" --projectId "$vault_id" \
  --env "$2" --path "$3" --silent 2>&1 |
  awk '
    /^[[:space:]]*($|#)/ { next }
    /^[A-Za-z_][A-Za-z0-9_]*=[[:space:]]*$/ { sub(/=.*/, ""); print; next }
    { invalid = 1 }
    END { exit invalid }
  ' | LC_ALL=C sort -u); then
  printf 'list-secret-names.sh: inventory failed or returned an unexpected format\n' >&2
  exit 1
fi
if [ -n "$names" ]; then
  printf '%s\n' "$names"
fi
