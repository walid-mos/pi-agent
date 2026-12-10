---
name: hetzner
description: Our rules for provisioning Hetzner Cloud servers on demand, checking project inventory and live availability, quoting the full cost for user approval, verifying access, and cleaning up temporary servers. Use when pricing, creating, resizing, inspecting or retiring a Hetzner Cloud VPS. Storage Boxes stay with backups, tailnet administration with tailscale, and secrets with infisical.
---

# Hetzner: Cloud servers on demand

## Identify the project and quote the server

Confirm which Hetzner Cloud project owns the workload. A Cloud API token sees one project, so an empty inventory only confirms what that token can see. Check existing servers before proposing a new one. Use the `nextnode-infrastructure` skill for a VPS that will host NextNode deployments. Its VPS assignment and release pipeline own provisioning and expect to find their own managed server. Use the [Hetzner Cloud Console](https://console.hetzner.cloud/) for a standalone VPS.

Run `scripts/call-api.sh VAULT ENV FOLDER RESOURCE [PAGE]` for read-only inventory and pricing. It needs Bash, curl, jq, and the Infisical CLI. It uses `HETZNER_API_TOKEN` via the `infisical` skill. For the shared tool credential, the arguments are `core main /tools/hetzner`. For NextNode, confirm the platform vault and use its credential. Follow `.meta.pagination.next_page` when present.

- `servers` lists hosts in the project. `firewalls` and `ssh_keys` show available access configuration.
- `server_types` gives CPU, memory, disk, architecture, and hourly and monthly server rates by location. Check the type and location for deprecation and confirm the location has `available: true`.
- `pricing` gives the currency, net and gross rates, primary IP charges, backup percentage, volume pricing, and traffic rates. Include every selected extra, including public IPv4 when enabled. Use the Console estimate to confirm any item whose billing basis is unclear.

Before any billable create or change, show the user the project, purpose, server type, location, image, access and public ports, and each billed item. Give the total hourly rate, monthly estimate, tax basis, and expected total for a temporary test, including any relevant traffic charges. Agree on the test duration and cleanup plan. Wait for explicit approval of that configuration and price. Recheck availability and prices just before provisioning. If the approved configuration or price changes, quote it again and get approval.

## Provision and verify

1. For NextNode, use the platform-owned VPS assignment and run the release through the existing pipeline. For a standalone VPS, open the approved project in the Cloud Console and choose **Add Server**. Select the approved location, image, type, networking, and extras, attach the planned firewall and SSH public key, and confirm the final price before selecting **Create & Buy**.
2. Define how you will reach the server before creating it. Use private SSH over Tailscale where configured, or limit public SSH to the approved source addresses. Follow `tailscale` for enrollment and `web` for interactive Console access. Keep one-time keys and any bootstrap credentials out of the transcript, command history, and Git.
3. Record the server ID and confirm that it is running, its firewall is attached, and the configured access path works. Verify the SSH host identity through a trusted channel and check `cloud-init status --long` when using cloud-init. Check the intended service through its real endpoint before calling the VPS ready. If provisioning times out, check inventory and actions before retrying to avoid duplicate charges.

## Retire a temporary server

A powered-off server can still incur charges. At the agreed end of the test, identify the exact server and attached resources, confirm what data must be retained, and obtain approval for any deletion the user has not already approved. Use the owning workflow for managed resources. Verify in Cloud inventory that cleanup removed the approved resources and check for independently billed IPs, volumes, and snapshots. Remove any stale Tailscale peer through the `tailscale` skill when that cleanup is authorized.
