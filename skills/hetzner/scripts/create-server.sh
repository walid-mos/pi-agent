#!/bin/bash
# usage: create-server.sh --name NAME --type TYPE --location LOC [options]
# Provisions a Hetzner Cloud server with a locked-down firewall and Tailscale SSH by default,
# keeping the one-time Tailscale auth key and Hetzner's POST /servers response (including any
# root_password) strictly inside a 0700 temp directory that is securely wiped on exit.
# Run ONLY after quoting the live price with quote-server.sh and receiving user approval.
set -euo pipefail

DEFAULT_IMAGE="ubuntu-24.04"       # standard LTS base image available on both x86 and arm
DEFAULT_TS_TAG="tag:server"        # role tag for cloud servers in the tailnet policy
TS_KEY_EXPIRY_SECONDS=3600         # 1-hour limit matches the tailscale skill's one-time key rule
ACTION_POLL_SECONDS=3              # short interval between Hetzner action status checks
ACTION_TIMEOUT_SECONDS=180         # bounded wait so a stuck cloud action fails loudly

die() { echo "create-server.sh: $*" >&2; exit 1; }
usage() {
  cat >&2 <<'EOF'
usage: create-server.sh --name NAME --type TYPE --location LOC [options]
  --vault SLUG            Infisical vault slug (default: core)
  --env ENV               Infisical environment (default: main)
  --path FOLDER           Infisical folder (default: /tools/hetzner for core, / otherwise)
  --image IMAGE           OS image name (default: ubuntu-24.04)
  --no-ipv4               Disable public IPv4 (IPv6 only)
  --no-ipv6               Disable public IPv6
  --allow-ports PORTS     Comma-separated public inbound TCP ports (e.g. 80,443); default: none
  --firewall-id ID        Attach an existing firewall ID instead of creating a dedicated one
  --tailscale-tag TAG     Join tailnet via cloud-init with one-time key carrying TAG (default: tag:server)
  --no-tailscale          Skip Tailscale join (requires at least one --ssh-key)
  --ssh-key ID_OR_NAME    Attach a Hetzner SSH key (repeatable; required with --no-tailscale)
  --label KEY=VALUE       Attach a server label (repeatable)
  --protect               Enable delete and rebuild protection after creation
  --backup                Enable Hetzner automated backups after creation (+20% server cost)
EOF
  exit 2
}

here="$(cd "$(dirname "$0")" && pwd)"
ts_api="$here/../../tailscale/scripts/call-api.sh"

vault_args=()
name=""
server_type=""
location=""
image="$DEFAULT_IMAGE"
ipv4=1
ipv6=1
allow_ports=""
firewall_id=""
ts_enabled=1
ts_tag="$DEFAULT_TS_TAG"
ssh_keys=()
labels=()
protect=0
backup=0

while [ $# -gt 0 ]; do
  case "$1" in
    --vault)         [ $# -ge 2 ] || usage; vault_args+=(--vault "$2"); shift 2 ;;
    --env)           [ $# -ge 2 ] || usage; vault_args+=(--env "$2"); shift 2 ;;
    --path)          [ $# -ge 2 ] || usage; vault_args+=(--path "$2"); shift 2 ;;
    --name)          [ $# -ge 2 ] || usage; name="$2"; shift 2 ;;
    --type)          [ $# -ge 2 ] || usage; server_type="$2"; shift 2 ;;
    --location)      [ $# -ge 2 ] || usage; location="$2"; shift 2 ;;
    --image)         [ $# -ge 2 ] || usage; image="$2"; shift 2 ;;
    --no-ipv4)       ipv4=0; shift ;;
    --no-ipv6)       ipv6=0; shift ;;
    --allow-ports)   [ $# -ge 2 ] || usage; allow_ports="$2"; shift 2 ;;
    --firewall-id)   [ $# -ge 2 ] || usage; firewall_id="$2"; shift 2 ;;
    --tailscale-tag) [ $# -ge 2 ] || usage; ts_tag="$2"; ts_enabled=1; shift 2 ;;
    --no-tailscale)  ts_enabled=0; shift ;;
    --ssh-key)       [ $# -ge 2 ] || usage; ssh_keys+=("$2"); shift 2 ;;
    --label)         [ $# -ge 2 ] || usage; labels+=("$2"); shift 2 ;;
    --protect)       protect=1; shift ;;
    --backup)        backup=1; shift ;;
    *)               usage ;;
  esac
done

[ -n "$name" ] && [ -n "$server_type" ] && [ -n "$location" ] || usage
[[ "$name" =~ ^[a-z0-9]([a-z0-9-]*[a-z0-9])?$ ]] \
  || die "--name must be a lowercase DNS label (a-z, 0-9, hyphens), got '$name'"
[ "$ipv4" -eq 1 ] || [ "$ipv6" -eq 1 ] || die "cannot disable both IPv4 and IPv6"
if [ -n "$allow_ports" ] && [ -n "$firewall_id" ]; then
  die "--allow-ports and --firewall-id are mutually exclusive"
fi
if [ -n "$firewall_id" ] && ! [[ "$firewall_id" =~ ^[0-9]+$ ]]; then
  die "--firewall-id must be numeric, got '$firewall_id'"
fi
if [ "$ts_enabled" -eq 1 ]; then
  [[ "$ts_tag" == tag:* ]] || die "--tailscale-tag must start with tag:, got '$ts_tag'"
  [ -x "$ts_api" ] || die "tailscale helper not found at $ts_api"
else
  [ "${#ssh_keys[@]}" -gt 0 ] \
    || die "--no-tailscale requires at least one --ssh-key so Hetzner does not rely on a root password"
fi

rules_json="[]"
if [ -n "$allow_ports" ]; then
  IFS=',' read -r -a port_list <<< "$allow_ports"
  for p in "${port_list[@]}"; do
    [[ "$p" =~ ^[0-9]+(-[0-9]+)?$ ]] || die "invalid TCP port or range in --allow-ports: '$p'"
    rules_json=$(jq -nc --argjson arr "$rules_json" --arg port "$p" \
      '$arr + [{direction:"in",protocol:"tcp",port:$port,source_ips:["0.0.0.0/0","::/0"]}]')
  done
fi

labels_json="{}"
for kv in ${labels[@]+"${labels[@]}"}; do
  [[ "$kv" == *=* ]] || die "--label must be KEY=VALUE, got '$kv'"
  k="${kv%%=*}"
  v="${kv#*=}"
  [ -n "$k" ] || die "--label key cannot be empty in '$kv'"
  labels_json=$(jq -nc --argjson obj "$labels_json" --arg k "$k" --arg v "$v" '$obj + {($k): $v}')
done

hz_api() {
  "$here/call-api.sh" ${vault_args[@]+"${vault_args[@]}"} "$@"
}

wait_action() {
  local action_id="$1" elapsed=0 status err
  while [ "$elapsed" -lt "$ACTION_TIMEOUT_SECONDS" ]; do
    hz_api GET "actions/$action_id" -o "$d/action.json" 2>/dev/null \
      || die "failed to poll Hetzner action $action_id"
    status=$(jq -r '.action.status // empty' "$d/action.json")
    case "$status" in
      success) return 0 ;;
      error)
        err=$(jq -r '.action.error.message // "unknown error"' "$d/action.json")
        die "Hetzner action $action_id failed: $err"
        ;;
    esac
    sleep "$ACTION_POLL_SECONDS"
    elapsed=$((elapsed + ACTION_POLL_SECONDS))
  done
  die "Hetzner action $action_id did not finish within ${ACTION_TIMEOUT_SECONDS}s"
}

umask 077
d="$(mktemp -d)"
created_firewall_id=""
created_ts_key_id=""
server_created=0

cleanup() {
  local rc=$?
  if [ "$server_created" -eq 0 ]; then
    if [ -n "$created_firewall_id" ]; then
      hz_api DELETE "firewalls/$created_firewall_id" >/dev/null 2>&1 || true
    fi
    if [ -n "$created_ts_key_id" ]; then
      "$ts_api" DELETE "tailnet/-/keys/$created_ts_key_id" >/dev/null 2>&1 || true
    fi
  fi
  find "$d" -type f -exec sh -c 'rm -P "$1" 2>/dev/null || shred -u "$1" 2>/dev/null || rm -f "$1"' _ {} \; 2>/dev/null || true
  rmdir "$d" 2>/dev/null || true
  exit "$rc"
}
trap cleanup EXIT

# Pre-create validation (read-only) before mutating any resource.
"$here/quote-server.sh" ${vault_args[@]+"${vault_args[@]}"} \
  --location "$location" --type "$server_type" >/dev/null

hz_api GET "servers?name=$name" -o "$d/existing.json" 2>/dev/null \
  || die "failed to check existing servers"
if [ "$(jq '.servers | length' "$d/existing.json")" -gt 0 ]; then
  die "a server named '$name' already exists in this Hetzner project"
fi

ssh_key_ids_json="[]"
if [ "${#ssh_keys[@]}" -gt 0 ]; then
  hz_api GET "ssh_keys?per_page=50" -o "$d/ssh-keys.json" 2>/dev/null \
    || die "failed to list Hetzner SSH keys"
  for ref in "${ssh_keys[@]}"; do
    key_id=$(jq -r --arg ref "$ref" \
      '.ssh_keys[] | select((.id | tostring) == $ref or .name == $ref) | .id' "$d/ssh-keys.json" | head -n 1)
    [ -n "$key_id" ] || die "SSH key '$ref' not found in this Hetzner project"
    ssh_key_ids_json=$(jq -nc --argjson arr "$ssh_key_ids_json" --argjson id "$key_id" '$arr + [$id]')
  done
fi

if [ -n "$firewall_id" ]; then
  hz_api GET "firewalls/$firewall_id" -o "$d/fw.json" 2>/dev/null \
    || die "firewall ID $firewall_id not found in this Hetzner project"
else
  jq -nc --arg name "$name" --argjson rules "$rules_json" '{name:$name,rules:$rules}' > "$d/fw-req.json"
  hz_api POST firewalls -H 'Content-Type: application/json' --data-binary @"$d/fw-req.json" -o "$d/fw.json" 2>/dev/null \
    || die "failed to create firewall '$name'"
  firewall_id=$(jq -r '.firewall.id // empty' "$d/fw.json")
  [ -n "$firewall_id" ] || die "firewall creation returned no ID"
  created_firewall_id="$firewall_id"
fi

if [ "$ts_enabled" -eq 1 ]; then
  ts_body=$(jq -nc --arg t "$ts_tag" --arg desc "hetzner:$name" --argjson exp "$TS_KEY_EXPIRY_SECONDS" \
    '{capabilities:{devices:{create:{reusable:false,ephemeral:false,preauthorized:true,tags:[$t]}}},expirySeconds:$exp,description:$desc}')
  "$ts_api" POST tailnet/-/keys -H 'Content-Type: application/json' -d "$ts_body" -o "$d/ts.json" 2>/dev/null \
    || die "failed to create one-time Tailscale auth key for tag '$ts_tag'"
  created_ts_key_id=$(jq -r '.id // empty' "$d/ts.json")
  jq -e '.key | type == "string" and length > 0' "$d/ts.json" >/dev/null \
    || die "Tailscale auth key response contained no key"

  cat > "$d/bootstrap.sh" <<EOF
#!/bin/sh
set -eu
cleanup() { rm -f /run/ts-authkey; }
trap cleanup EXIT
curl -fsSL https://tailscale.com/install.sh | sh
systemctl enable --now tailscaled
tailscale up --hostname=${name} --ssh --accept-dns=false --auth-key=file:/run/ts-authkey
EOF

  {
    printf '#cloud-config\n'
    jq -n \
      --slurpfile ts "$d/ts.json" \
      --rawfile script "$d/bootstrap.sh" \
      '{
        ssh_pwauth: false,
        packages: ["curl", "ca-certificates"],
        write_files: [
          {path: "/run/ts-authkey", permissions: "0600", content: ($ts[0].key + "\n")},
          {path: "/usr/local/sbin/bootstrap-tailscale.sh", permissions: "0700", content: $script}
        ],
        runcmd: [["/usr/local/sbin/bootstrap-tailscale.sh"]]
      }'
  } > "$d/cloud-init.yaml"
else
  printf '#cloud-config\n{"ssh_pwauth":false}\n' > "$d/cloud-init.yaml"
fi

jq -n \
  --arg name "$name" \
  --arg type "$server_type" \
  --arg location "$location" \
  --arg image "$image" \
  --argjson fw_id "$firewall_id" \
  --argjson ipv4 "$([ "$ipv4" -eq 1 ] && echo true || echo false)" \
  --argjson ipv6 "$([ "$ipv6" -eq 1 ] && echo true || echo false)" \
  --argjson ssh_keys "$ssh_key_ids_json" \
  --argjson labels "$labels_json" \
  --rawfile userdata "$d/cloud-init.yaml" \
  '{
    name: $name,
    server_type: $type,
    location: $location,
    image: $image,
    start_after_create: true,
    public_net: {enable_ipv4: $ipv4, enable_ipv6: $ipv6},
    firewalls: [{firewall: $fw_id}],
    user_data: $userdata,
    labels: $labels
  } + (if ($ssh_keys | length) > 0 then {ssh_keys: $ssh_keys} else {} end)' > "$d/server-req.json"

hz_api POST servers -H 'Content-Type: application/json' --data-binary @"$d/server-req.json" -o "$d/server-resp.json" 2>/dev/null \
  || die "server creation failed: $(jq -r '.error.message // "see Hetzner API response"' "$d/server-resp.json" 2>/dev/null || echo unknown)"

server_id=$(jq -r '.server.id // empty' "$d/server-resp.json")
[ -n "$server_id" ] || die "server creation returned no server ID"
server_created=1

create_action=$(jq -r '.action.id // empty' "$d/server-resp.json")
[ -n "$create_action" ] && wait_action "$create_action"

if [ "$backup" -eq 1 ]; then
  hz_api POST "servers/$server_id/actions/enable_backup" -o "$d/bk.json" 2>/dev/null \
    || die "failed to enable backups on server $server_id"
  bk_action=$(jq -r '.action.id // empty' "$d/bk.json")
  [ -n "$bk_action" ] && wait_action "$bk_action"
fi

if [ "$protect" -eq 1 ]; then
  hz_api POST "servers/$server_id/actions/change_protection" \
    -H 'Content-Type: application/json' -d '{"delete":true,"rebuild":true}' -o "$d/prot.json" 2>/dev/null \
    || die "failed to enable delete/rebuild protection on server $server_id"
  prot_action=$(jq -r '.action.id // empty' "$d/prot.json")
  [ -n "$prot_action" ] && wait_action "$prot_action"
fi

hz_api GET "servers/$server_id" -o "$d/final.json" 2>/dev/null \
  || die "server $server_id was created, but reading back its final state failed"

jq \
  --arg ts_key_id "$created_ts_key_id" \
  --argjson fw_id "$firewall_id" \
  '{
    id: .server.id,
    name: .server.name,
    status: .server.status,
    server_type: .server.server_type.name,
    architecture: .server.server_type.architecture,
    location: .server.location.name,
    ipv4: (.server.public_net.ipv4.ip // null),
    ipv6: (.server.public_net.ipv6.ip // null),
    firewall_id: $fw_id,
    protection: .server.protection,
    backup_window: .server.backup_window,
    labels: .server.labels,
    tailscale_key_id: (if $ts_key_id == "" then null else $ts_key_id end)
  }' "$d/final.json"
