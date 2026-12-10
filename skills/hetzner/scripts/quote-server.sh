#!/bin/bash
# usage: quote-server.sh [--vault SLUG [--env ENV] [--path FOLDER]] [--location LOC] [--type TYPE] [--no-ipv4] [--backup] [--volume-gb N]
# Queries live Hetzner Cloud server types, per-location availability, and pricing.
# Without --type: prints currently available, non-deprecated types at --location (default: fsn1; "all" for every location).
# With --type: verifies availability at --location and prints an itemized hourly and monthly quote.
set -euo pipefail

DEFAULT_LOCATION="fsn1"  # Falkenstein (EU) is the standard default location unless another is requested
PAGE_SIZE=50             # Hetzner Cloud API caps server_types pagination at 50 per page

die() { echo "quote-server.sh: $*" >&2; exit 1; }
usage() {
  echo "usage: quote-server.sh [--vault SLUG [--env ENV] [--path FOLDER]] [--location LOC] [--type TYPE] [--no-ipv4] [--backup] [--volume-gb N]" >&2
  exit 2
}

here="$(cd "$(dirname "$0")" && pwd)"
vault_args=()
location="$DEFAULT_LOCATION"
server_type=""
ipv4=1
backup=0
volume_gb=0

while [ $# -gt 0 ]; do
  case "$1" in
    --vault)     [ $# -ge 2 ] || usage; vault_args+=(--vault "$2"); shift 2 ;;
    --env)       [ $# -ge 2 ] || usage; vault_args+=(--env "$2"); shift 2 ;;
    --path)      [ $# -ge 2 ] || usage; vault_args+=(--path "$2"); shift 2 ;;
    --location)  [ $# -ge 2 ] || usage; location="$2"; shift 2 ;;
    --type)      [ $# -ge 2 ] || usage; server_type="$2"; shift 2 ;;
    --no-ipv4)   ipv4=0; shift ;;
    --backup)    backup=1; shift ;;
    --volume-gb) [ $# -ge 2 ] || usage; volume_gb="$2"; shift 2 ;;
    *)           usage ;;
  esac
done

[[ "$volume_gb" =~ ^[0-9]+$ ]] || die "--volume-gb must be a non-negative integer, got '$volume_gb'"
if [ -n "$server_type" ] && [ "$location" = "all" ]; then
  die "--location all cannot be combined with --type"
fi

umask 077
d="$(mktemp -d)"
trap 'rm -rf "$d"' EXIT

# Fetch every page of server_types so quotes never silently truncate.
page=1
printf '[]\n' > "$d/types.json"
while true; do
  "$here/call-api.sh" ${vault_args[@]+"${vault_args[@]}"} GET "server_types?per_page=${PAGE_SIZE}&page=${page}" -o "$d/page.json" 2>/dev/null \
    || die "failed to query server_types page $page"
  jq -s '.[0] + .[1].server_types' "$d/types.json" "$d/page.json" > "$d/types.next.json"
  mv "$d/types.next.json" "$d/types.json"
  next=$(jq -r '.meta.pagination.next_page // empty' "$d/page.json")
  [ -n "$next" ] || break
  page="$next"
done

"$here/call-api.sh" ${vault_args[@]+"${vault_args[@]}"} GET pricing -o "$d/pricing.json" 2>/dev/null \
  || die "failed to query pricing"

if [ -z "$server_type" ]; then
  jq -r \
    --arg loc "$location" \
    --argjson ipv4 "$ipv4" \
    --argjson backup "$backup" \
    --argjson vol_gb "$volume_gb" \
    --slurpfile pricing "$d/pricing.json" \
    '
    def fmt2: ((. * 100 | round) / 100 | tostring | if contains(".") then (split(".") | .[0] + "." + ((.[1] + "00")[0:2])) else . + ".00" end);
    def fmt4: ((. * 10000 | round) / 10000 | tostring | if contains(".") then (split(".") | .[0] + "." + ((.[1] + "0000")[0:4])) else . + ".0000" end);
    ($pricing[0].pricing) as $pr |
    ($pr.currency) as $cur |
    (($pr.vat_rate | tonumber) * 100 | round / 100) as $vat |
    (($pr.server_backup.percentage | tonumber) / 100) as $bk_rate |
    ($pr.volume.price_per_gb_month.gross | tonumber) as $vol_gross |
    [
      .[]
      | select(.deprecation == null)
      | . as $t
      | (.locations[]? | select(.available == true and .deprecation == null and ($loc == "all" or .name == $loc))) as $l
      | ($t.prices[]? | select(.location == $l.name)) as $p
      | ($pr.primary_ips[]? | select(.type == "ipv4") | .prices[]? | select(.location == $l.name)) as $ip4
      | ($p.price_hourly.gross | tonumber) as $sh
      | ($p.price_monthly.gross | tonumber) as $sm
      | (if $ipv4 == 1 then ($ip4.price_hourly.gross | tonumber) else 0 end) as $ih
      | (if $ipv4 == 1 then ($ip4.price_monthly.gross | tonumber) else 0 end) as $im
      | (if $backup == 1 then $sh * $bk_rate else 0 end) as $bh
      | (if $backup == 1 then $sm * $bk_rate else 0 end) as $bm
      | ($vol_gb * $vol_gross) as $vm
      | {
          name: $t.name,
          loc: $l.name,
          arch: $t.architecture,
          cpu: $t.cpu_type,
          cores: $t.cores,
          ram: $t.memory,
          disk: $t.disk,
          hourly: ($sh + $ih + $bh),
          monthly: ($sm + $im + $bm + $vm)
        }
    ]
    | sort_by(.monthly, .name, .loc)
    | if length == 0 then
        error("no available non-deprecated server types found for location " + $loc)
      else
        (
          "Currency: \($cur) | VAT: \($vat)% | IPv4: \(if $ipv4 == 1 then "included" else "disabled" end) | Backup: \(if $backup == 1 then "included (+20%)" else "off" end) | Volume: \($vol_gb) GB",
          "TYPE\tLOC\tARCH\tCPU\tVCPU\tRAM\tDISK\tHOURLY\tMONTHLY",
          (.[] | "\(.name)\t\(.loc)\t\(.arch)\t\(.cpu)\t\(.cores)\t\(.ram)GB\t\(.disk)GB\t\(.hourly | fmt4)\t\(.monthly | fmt2)")
        )
      end
    ' "$d/types.json"
  exit 0
fi

# Specific type quote: verify existence, deprecation, and per-location availability first.
status_msg=$(jq -r \
  --arg type "$server_type" \
  --arg loc "$location" \
  '
  (map(select(.name == $type)) | .[0]) as $t
  | if $t == null then
      "ERR:unknown server type \($type)"
    else
      ($t.locations[]? | select(.name == $loc)) as $l
      | ([$t.locations[]? | select(.available == true and .deprecation == null) | .name] | join(", ")) as $avail
      | if $l == null then
          "ERR:\($type) is not offered in \($loc) (currently available in: \(if $avail == "" then "none" else $avail end))"
        elif $l.deprecation != null then
          "ERR:\($type) is deprecated in \($loc) (unavailable_after: \($l.deprecation.unavailable_after // "announced"); currently available in: \(if $avail == "" then "none" else $avail end))"
        elif $l.available != true then
          "ERR:\($type) is currently unavailable (out of stock) in \($loc) (currently available in: \(if $avail == "" then "none" else $avail end))"
        else
          "OK"
        end
    end
  ' "$d/types.json")

case "$status_msg" in
  OK) ;;
  ERR:*) die "${status_msg#ERR:}" ;;
  *) die "unexpected availability check output: $status_msg" ;;
esac

jq -r \
  --arg type "$server_type" \
  --arg loc "$location" \
  --argjson ipv4 "$ipv4" \
  --argjson backup "$backup" \
  --argjson vol_gb "$volume_gb" \
  --slurpfile pricing "$d/pricing.json" \
  '
  def fmt2: ((. * 100 | round) / 100 | tostring | if contains(".") then (split(".") | .[0] + "." + ((.[1] + "00")[0:2])) else . + ".00" end);
  def fmt4: ((. * 10000 | round) / 10000 | tostring | if contains(".") then (split(".") | .[0] + "." + ((.[1] + "0000")[0:4])) else . + ".0000" end);
  ($pricing[0].pricing) as $pr |
  ($pr.currency) as $cur |
  (($pr.vat_rate | tonumber) * 100 | round / 100) as $vat |
  (($pr.server_backup.percentage | tonumber) / 100) as $bk_rate |
  ($pr.volume.price_per_gb_month.net | tonumber) as $vol_net |
  ($pr.volume.price_per_gb_month.gross | tonumber) as $vol_gross |
  (map(select(.name == $type)) | .[0]) as $t |
  ($t.prices[] | select(.location == $loc)) as $p |
  ($pr.primary_ips[] | select(.type == "ipv4") | .prices[] | select(.location == $loc)) as $ip4 |
  ($p.price_hourly.net | tonumber) as $sh_net |
  ($p.price_hourly.gross | tonumber) as $sh_gross |
  ($p.price_monthly.net | tonumber) as $sm_net |
  ($p.price_monthly.gross | tonumber) as $sm_gross |
  (if $ipv4 == 1 then ($ip4.price_hourly.net | tonumber) else 0 end) as $ih_net |
  (if $ipv4 == 1 then ($ip4.price_hourly.gross | tonumber) else 0 end) as $ih_gross |
  (if $ipv4 == 1 then ($ip4.price_monthly.net | tonumber) else 0 end) as $im_net |
  (if $ipv4 == 1 then ($ip4.price_monthly.gross | tonumber) else 0 end) as $im_gross |
  (if $backup == 1 then $sh_net * $bk_rate else 0 end) as $bh_net |
  (if $backup == 1 then $sh_gross * $bk_rate else 0 end) as $bh_gross |
  (if $backup == 1 then $sm_net * $bk_rate else 0 end) as $bm_net |
  (if $backup == 1 then $sm_gross * $bk_rate else 0 end) as $bm_gross |
  ($vol_gb * $vol_net) as $vm_net |
  ($vol_gb * $vol_gross) as $vm_gross |
  (($p.included_traffic / 1099511627776) | round) as $tb |
  "Server:       \($t.name) (\($t.architecture), \($t.cpu_type), \($t.cores) vCPU, \($t.memory) GB RAM, \($t.disk) GB disk)",
  "Location:     \($loc) (available: true, included traffic: \($tb) TB)",
  "Base server:  \($cur) \($sh_gross | fmt4)/h | \($cur) \($sm_gross | fmt2)/mo",
  "Primary IPv4: \(if $ipv4 == 1 then "\($cur) \($ih_gross | fmt4)/h | \($cur) \($im_gross | fmt2)/mo" else "disabled (IPv6 only)" end)",
  "Backups:      \(if $backup == 1 then "\($cur) \($bh_gross | fmt4)/h | \($cur) \($bm_gross | fmt2)/mo (+20%)" else "disabled" end)",
  "Volume:       \(if $vol_gb > 0 then "\($vol_gb) GB -> \($cur) \($vm_gross | fmt2)/mo (pro-rated hourly)" else "none" end)",
  "Total hourly: \($cur) \(($sh_gross + $ih_gross + $bh_gross) | fmt4)/h\(if $vol_gb > 0 then " (+ volume pro-rated)" else "" end)",
  "Total month:  \($cur) \(($sm_gross + $im_gross + $bm_gross + $vm_gross) | fmt2)/mo (net: \($cur) \(($sm_net + $im_net + $bm_net + $vm_net) | fmt2)/mo, VAT: \($vat)%)"
  ' "$d/types.json"
