---
name: hetzner
description: Our rules for provisioning, inspecting and deleting Hetzner Cloud servers and networking on demand through the Hetzner Cloud API - checking live availability and total pricing before user approval, selecting the target project vault from Infisical without exposing tokens, locking down firewalls and SSH access through Tailscale, protecting or tearing down servers cleanly, and avoiding Hetzner API traps. Use when listing, creating, sizing, pricing, inspecting, protecting, resizing or deleting a Hetzner Cloud server, firewall, volume, network, SSH key or IP, or troubleshooting a Hetzner VPS, even for a one-line change. Hetzner Storage Boxes stay with backups; tailnet policy and auth keys stay with tailscale; secret storage stays with infisical.
---

# Hetzner: provisioning and managing Cloud servers on demand

All on-demand Hetzner Cloud operations run through `https://api.hetzner.cloud/v1` from the user's machine with tokens
read from Infisical at run time. Never guess server existence, stock or prices from memory or from a stale Tailscale
peer list: query the live API first. If a repository manages its own servers through a central CI/IaC pipeline, use
that pipeline rather than provisioning its servers manually here.

## Calling the API

Run every Hetzner Cloud request through `scripts/call-api.sh [--vault SLUG [--env ENV] [--path FOLDER]] METHOD PATH [curl args...]`
(needs `bash`, `curl`, `infisical`, `jq`). `PATH` is relative to `https://api.hetzner.cloud/v1/`.

- Default token location: `core:/tools/hetzner` (`HETZNER_API_TOKEN`, env `main`).
- A Hetzner Cloud API token is scoped to **one Hetzner Cloud project**. When the server belongs to another project
  vault, pass `--vault <slug>` (defaults to env `main` and folder `/`; override with `--env` / `--path` if needed).
  Confirm which project/vault the server belongs to before creating anything.
- `scripts/call-api.sh` keeps `HETZNER_API_TOKEN` in memory, passes `Authorization: Bearer` through a file descriptor,
  prints `HTTP <code>` on stderr, and exits non-zero for status >= 400 while keeping the JSON body on stdout.
- Endpoints whose responses can contain passwords (`POST servers`, `POST servers/*/actions/reset_password`,
  `POST servers/*/actions/request_console`) are refused without `-o FILE` so passwords never enter the transcript.

```sh
# Inspect existing servers and billed resources in a project
bash <this skill's directory>/scripts/call-api.sh GET servers \
  | jq '[.servers[] | {id, name, status, type: .server_type.name, location: .location.name, ipv4: .public_net.ipv4.ip, protection}]'
bash <this skill's directory>/scripts/call-api.sh GET primary_ips | jq '[.primary_ips[] | {id, ip, type, assignee_id}]'
```

## Quote and approval before creating or resizing

Never create a server, volume, primary IP, floating IP, load balancer or snapshot, and never enable backups or resize a
server, before showing the user the live configuration and total price and receiving explicit approval.

Run `scripts/quote-server.sh` (needs `bash`, `curl`, `infisical`, `jq`) against the target vault to read live
availability and prices:

```sh
# Compare currently available server types at a location (includes Primary IPv4 by default)
bash <this skill's directory>/scripts/quote-server.sh --location fsn1

# Itemized live quote for one specific configuration (fails loudly if out of stock or deprecated)
bash <this skill's directory>/scripts/quote-server.sh --location fsn1 --type cpx12 --backup --volume-gb 20
```

Present this summary when asking the user to approve:

- Target Hetzner project (Infisical vault), server name, and purpose/labels
- Server type, architecture, vCPU, RAM, disk, OS image, and location (verified `available: true`)
- Network and exposure: IPv4 on/off (Primary IPv4 is billed on top of the server price; IPv6 is free), public inbound
  firewall ports (default: none), and Tailscale role tag (default: `tag:server`)
- Optional add-ons: Hetzner backups (+20% of server price) and extra volumes
- Total **hourly** and **monthly** cost (currency, net/gross, and VAT rate from `GET pricing`)
- Lifecycle: temporary (no delete protection; removed after use) or persistent (`--protect` enabled)

## Provisioning a server on demand

Inspect live `GET servers` and `GET firewalls` first so you never collide with an existing name or orphan a firewall.

Default access is **Tailscale SSH** (`tag:server`) behind a Hetzner Cloud Firewall with zero inbound rules (blocks all
unsolicited public traffic while allowing outbound connections). Open public TCP ports (`--allow-ports 80,443`) only
when the user asks for public HTTP/HTTPS. Never expose public port `22` unless explicitly requested with a restricted
source IP and an SSH key.

After the user approves the quote, run `scripts/create-server.sh` (needs `bash`, `curl`, `infisical`, `jq`, and for
Tailscale bootstrap `../tailscale/scripts/call-api.sh`):

```sh
bash <this skill's directory>/scripts/create-server.sh \
  --name my-host --type cpx12 --location fsn1 --label purpose=sandbox
```

What `scripts/create-server.sh` guarantees:

- Re-checks live stock and rejects duplicate names before creating any resource.
- Creates a locked-down firewall (or attaches `--firewall-id`), mints a one-time pre-authorized Tailscale auth key
  valid 1 hour without printing it, embeds it in `/run/ts-authkey` (`0600`, RAM tmpfs) with `ssh_pwauth: false`, and
  deletes it on exit inside cloud-init.
- Refuses `--no-tailscale` unless at least one `--ssh-key` is supplied so no server falls back to a root password.
- Writes `POST servers` output to a `0600` temp file that is wiped on exit, polls the creation action, optionally
  enables `--backup` and `--protect`, and rolls back the new firewall and unused Tailscale key if creation fails.

Post-creation verification (required before reporting the server ready):

- With Tailscale: wait until `../tailscale/scripts/call-api.sh GET tailnet/-/devices` lists the hostname with the
  requested tag, confirm `GET tailnet/-/keys/<tailscale_key_id>` reports `invalid: true` (key consumed), and check
  `ssh -o BatchMode=yes root@<name> 'cloud-init status --wait'`.
- For persistent servers: confirm `protection.delete == true` and `protection.rebuild == true` in the returned JSON.

## Deleting and cleaning up a server

Deleting a server permanently destroys its local disk: confirm with the user before deleting any server, volume or
snapshot, and state whether any data must be backed up first.

1. If delete protection is enabled, disable it explicitly only after confirmation:
   `POST servers/<id>/actions/change_protection` with `{"delete":false,"rebuild":false}`.
2. Delete the server: `DELETE servers/<id>` and wait for its action to finish.
3. Delete its dedicated firewall (`DELETE firewalls/<id>`) once `applied_to` is empty.
4. Inspect `GET primary_ips`, `GET floating_ips`, `GET volumes` and `GET snapshots` to verify no unattached billed
   resource remains (confirm with the user before deleting any).
5. Remove the offline peer from Tailscale (`../tailscale/scripts/call-api.sh DELETE device/<device_id>`) so stale
   entries do not linger in the tailnet.

## Platform traps

- **`GET /datacenters` is retired (HTTP 410 Gone):** read per-location stock and deprecations from
  `GET server_types` under `.locations[] | {name, available, deprecation}`. A type can be non-deprecated globally yet
  out of stock or deprecated in specific EU locations (`fsn1`, `nbg1`, `hel1`).
- **Primary IPv4 is billed separately:** `GET server_types` prices exclude IPv4. Always add the location's IPv4 price
  from `GET pricing` (`.pricing.primary_ips`) unless passing `--no-ipv4`. Keep IPv4 enabled by default because some
  registries and hosts still require IPv4 egress.
- **API split:** Hetzner Cloud lives on `https://api.hetzner.cloud/v1`; Storage Boxes live on
  `https://api.hetzner.com/v1` (stay with `backups`).
- **Firewall rule semantics:** an empty `rules` array drops all unsolicited inbound traffic and allows all outbound
  traffic. Adding any `out` rule switches outbound to default-deny. A firewall cannot be deleted while attached to a
  server (`resource_in_use`).
- **Post-create actions:** `backups` and `protection` (`delete`/`rebuild`) are not fields on `POST servers`; enable
  them via `POST servers/<id>/actions/enable_backup` and `POST servers/<id>/actions/change_protection`.
- **Architecture matching:** `cax*` types are `arm`, while `cx*`/`cpx*`/`ccx*` are `x86`. System images like
  `ubuntu-24.04` exist for both, so match container images and downloaded binaries to the server's architecture.
