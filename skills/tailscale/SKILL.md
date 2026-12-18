---
name: tailscale
description: Our rules for administering the user's tailnet through the Tailscale API - policy (ACL) changes with ETag and built-in tests, tag conventions, one-time tagged auth keys, second HTTPS service on an existing host, device tags and key expiry, SSH host aliases. Use when adding a machine or service to the tailnet, isolating a service on the tailnet, exposing a service on its own hostname, changing who can reach what, creating an auth key, retagging a device, or debugging tailnet access, even for a one-line change.
---

# Tailscale: administering the tailnet

The tailnet policy is the source of truth for network access in the homelab. Every change goes through the API, is
validated, is protected by its own tests, and is read back. Nothing here is specific to a machine: tailnet name, tag
registry, addresses and IDs are read from Infisical (`core:/homelab/reference`), never written in this skill or in a repo.

## Before anything

- Load the local Infisical pointers: `. ~/.config/infisical/core.env` (`INFISICAL_DOMAIN`, `INFISICAL_CORE_ID`, rendered by
  chezmoi from the machine's local data). If the file is missing, stop and ask the user.
- Read the tag registry with the `infisical` skill's helper: `../infisical/scripts/print-reference.sh TAILSCALE_TAGS` (JSON `{tag: role}`).
- Every API call goes through `scripts/call-api.sh METHOD PATH [curl args]` (needs `infisical`, `curl`, `jq`, and
  `python3` for ACL writes). The OAuth client secret comes from Infisical and only lives in memory; the bearer token
  reaches curl through a file descriptor. The script prints `HTTP <code>` on stderr and exits non-zero for any status
  >= 400. On `POST`/`PUT` to `tailnet/-/acl`, it also requires `--data-binary @file` and `If-Match`, and refuses any
  new key in `tagOwners` unless `TAILSCALE_ALLOW_NEW_TAGS` names the exact user-approved tag(s). Never print the secret
  or the token.
- Work in a temporary directory outside any repository (`d=$(mktemp -d)`): policy files are private homelab data.

## Tag conventions

- **The tag set is closed to existing roles**: never add a tag to `tagOwners` unless the user explicitly asked for it
  or approved its exact name in this conversation. A task or plan asking to isolate a service or restrict its callers
  does not authorize a new tag, because per-service tags proliferate and turn the policy into a host list.
- **Never create a per-service, per-host, or per-container tag** (`tag:<service>`). A tag names a shared role carried
  by multiple machines, not one machine or service.
- **Private HTTPS on port 443**: reuse `tag:services` with `tailscale serve`. The existing tailnet policy controls
  access.
- **Restricted internal service (must not be reachable by Pots, workers, or other services)**: keep `tag:services`,
  expose it on a non-443 port (`tailscale serve --bg --https=8443 http://127.0.0.1:<port>`), add `<service>-v4` and
  `<service>-v6` to `hosts`, and write one host+port ACL rule from the intended caller(s) to `<service>-v4:8443` and
  `<service>-v6:8443`. Existing `tag:agents`, `tag:workers`, and `tag:services` rules only grant `:443`, so they are
  denied `:8443` without a new tag. If the service's own outbound tailnet traffic must also be narrower than
  `tag:services:443`, filter outbound `tailscale0` traffic in guest `nftables` (note that `tailscale serve` intercepts
  its inbound port in userspace netstack before `tailscale0`, so inbound access to that port is enforced by the
  Tailscale ACL).
- **Internet-facing HTTPS**: keep `tag:services`, add `tag:public`, and configure `tailscale funnel` for the intended
  port and paths. The tag grants permission to use Funnel; Funnel publishes the configured endpoint.
- **Only after the user explicitly approves a new role tag**: set its `tagOwners` to `autogroup:admin` and the admin
  OAuth client's tag (the one owning the other homelab tags in `tagOwners`, see the registry) so the agent can tag
  devices through the API, pass `TAILSCALE_ALLOW_NEW_TAGS=<tag>` on `POST tailnet/-/acl` (never set this variable
  without explicit user approval of that exact tag name), and update `TAILSCALE_TAGS` in `core:/homelab/reference` in
  the same change (`infisical secrets set TAILSCALE_TAGS=@file ...`). A tag must exist in `tagOwners` before an auth
  key or a device can carry it.

## Policy change checklist

The policy is HuJSON with comments: always GET it as HuJSON (the default, or `-H 'Accept: application/hujson'`) and send it
with `--data-binary @file` (`-d @file` strips newlines, so a `//` comment would swallow the rest of the policy).

- [ ] `scripts/call-api.sh GET tailnet/-/acl -D "$d/h0" -o "$d/p0.hujson"`. ETag: `etag=$(sed -n 's/^etag: //Ip' "$d/h0" | tr -d '\r')`
      (the value already includes its double quotes). `p0.hujson` is the rollback.
- [ ] Edit a copy (`p1.hujson`) with a small script that replaces fixed text **anchors** (an existing line or block copied
      exactly) and asserts each anchor occurs exactly once, so the edit is idempotent and fails loudly on drift.
      The policy uses `acls` (`{"action": "accept", "src": [...], "dst": ["tag:x:443"]}`); the user is written as their
      login, user devices as `autogroup:member`.
- [ ] Add **tests** for the change, in the policy's `tests` block:
      `{"src": "<caller>", "accept": ["tag:x:443"]}` for each intended caller and
      `{"src": "tag:<other>", "deny": ["tag:x:443"]}` for every other tag. A rule without tests is not done.
- [ ] `scripts/call-api.sh POST tailnet/-/acl/validate -H 'Content-Type: application/hujson' --data-binary @"$d/p1.hujson"`
      returns `{}`.
- [ ] Show the user the diff and get an explicit go before every `POST tailnet/-/acl`. A plan only pre-approves an ACL
      edit if it contains the exact diff, and never pre-approves adding a new tag.
- [ ] `scripts/call-api.sh POST tailnet/-/acl -H 'Content-Type: application/hujson' -H "If-Match: $etag" --data-binary @"$d/p1.hujson"`.
      The script enforces `--data-binary @file`, `If-Match`, and blocks any unapproved new key in `tagOwners`.
- [ ] Read back into `p1.readback` and `cmp` it with `p1.hujson`; record the new ETag. Tailscale may re-wrap long lines:
      if `cmp` differs, compare the parsed content (comments and trailing commas stripped) before concluding.
- [ ] Test real access for the callers concerned (curl through the tailnet, SSH). Deny paths are covered by the tests.

Order changes so access is never cut: add the new rule and tests, move devices, then remove the old rule.

### If the POST returns 412

Someone (maybe an earlier run of yours) changed the policy since your GET.
1. GET again into `p2.hujson` with headers. If `p2` equals `p1`, your change is already live: stop, nothing to do.
2. `diff p0.hujson p2.hujson` shows the other change; tell the user.
3. Re-run the edit script on `p2` (it asserts its anchors), validate, show the new diff, get a new go.
4. POST with the new ETag, read back. From now on **`p2` is the rollback**; never restore `p0`, it would erase the other
   change.

## Auth keys

- Keys are **one-time**, **pre-authorized**, **tagged** with exactly the role tag, non-ephemeral for servers, valid 1 hour.
- Create and deliver them in one step: `scripts/create-auth-key.sh <tag> <description> <ssh-target> <remote-file>`. The script
  writes `TS_AUTHKEY=...` into the remote file (`0600`) over SSH, compares SHA-256 on both sides and prints only the key ID.
  Never create a key any other way: an agent's shell has no terminal, so anything printed lands in the transcript.
- After the node joins: find it with `GET tailnet/-/devices` (filter on `hostname`), check `tags` and `keyExpiryDisabled`
  with `GET device/<id>`, check the key with `GET tailnet/-/keys/<keyId>` (`invalid: true`), then empty the remote file.
- Containers (`tailscale/tailscale` image): no `file:` prefix is documented for `TS_AUTHKEY`; pass it through a compose
  `env_file` (`0600`) with `TS_AUTH_ONCE=true` and a persistent `TS_STATE_DIR` volume. Userspace networking (the default)
  needs no `/dev/net/tun`; `tailscale serve` (`TS_SERVE_CONFIG`) provides the HTTPS endpoint.

## Devices

- Retag with `POST device/<id>/tags` and send the full tag list because the API replaces the existing tags.
  Tagged devices have key expiry disabled automatically. For a user-owned device that must stay up,
  `POST device/<id>/key` with `{"keyExpiryDisabled": true}`.
- Rename the machine on the device itself (`tailscale set --hostname=...`); the MagicDNS name and the `tailscale serve`
  certificate follow.

## Second HTTPS service on an existing host

MagicDNS and its TLS certificates allow only single-label names (`<name>.<tailnet>.ts.net`, never nested subdomains).
When a service must run on an existing host (for example to read its local files) and needs its own port-443 hostname
under the same role tag, run a second `tailscaled` unit in userspace networking on that host rather than adding
Tailscale Services (`svc:`) rules to the ACL policy or asking the user to define a service in the admin console:

- Give it its own state directory, socket and ephemeral port
  (`--tun=userspace-networking --statedir=/var/lib/tailscale-<name> --socket=/run/tailscale-<name>/tailscaled.sock --port=0`)
  so it never collides with the host's primary `tailscaled` or `tailscale0` interface.
- Join with a one-time pre-authorized auth key carrying the existing role tag (`scripts/create-auth-key.sh`), pass
  `--hostname=<name> --accept-dns=false`, and expose the local port with
  `tailscale --socket=/run/tailscale-<name>/tailscaled.sock serve --bg --https=443 http://127.0.0.1:<port>`.
- No ACL change and no new tag are needed because the existing role tag's rules already cover the new node; complete
  the post-join checks under **Auth keys** above.
- Use an extra port on the host's primary `tailscaled` (`tailscale serve --bg --https=<port> ...`) only when a
  port-443 hostname is not needed.

## SSH over the tailnet

- In `~/.ssh/config`, point `HostName` at the MagicDNS name and set `HostKeyAlias <short name>` so the same
  `known_hosts` entry works over the LAN and the tailnet.
- Never accept a host key blindly: compare `ssh-keyscan` fingerprints with the ones read on the machine itself, then
  append to `known_hosts`. Never disable `StrictHostKeyChecking`.

## Rollback

POST the rollback file with `If-Match` set to the current ETag, read it back, and restore the device tags that were
changed. Delete devices created for the change (`DELETE device/<id>`) and revoke unused keys (`DELETE tailnet/-/keys/<id>`).
