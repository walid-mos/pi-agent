#!/bin/bash
# usage: call-api.sh VAULT ENV FOLDER RESOURCE [PAGE]
set -euo pipefail

usage() {
  printf 'usage: %s VAULT ENV FOLDER {servers|server_types|pricing|firewalls|ssh_keys|primary_ips|floating_ips|volumes|load_balancers|images} [PAGE]\n' "$0" >&2
  exit 2
}

[[ $# -ge 4 && $# -le 5 ]] || usage
case "$4" in
  servers|server_types|pricing|firewalls|ssh_keys|primary_ips|floating_ips|volumes|load_balancers|images) ;;
  *) usage ;;
esac
page=${5:-1}
[[ "$page" =~ ^[1-9][0-9]*$ ]] || usage

here=$(cd "$(dirname "$0")" && pwd)
exec bash "$here/../../infisical/scripts/run-with-secrets.sh" "$1" "$2" "$3" -- bash -c '
  set -euo pipefail
  token=${HETZNER_API_TOKEN:?HETZNER_API_TOKEN is missing from the selected vault folder}
  unset HETZNER_API_TOKEN
  # Disable curl configuration so user defaults cannot change the destination or log the header.
  curl -q --fail --silent --show-error --max-time 30 \
    --header @<(printf "Authorization: Bearer %s\n" "$token") \
    "https://api.hetzner.cloud/v1/$1?page=$2"
' hetzner-api "$4" "$page"
