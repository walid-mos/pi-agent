---
name: backups
description: Our rules for backing up and restoring homelab services and personal data - post-quantum symmetric Restic encryption, isolated Hetzner Storage Box subaccounts, on-demand read-only mounts, local NAS mirrors, health monitoring, adding a new service or personal folder to backup, and disaster recovery. Use when checking backup status, backing up a new homelab service or personal item (photos, documents, archives, volumes), adding or rotating a Restic repository or Hetzner Storage Box subaccount, restoring Vaultwarden, Infisical, Proxmox containers or personal files, running a restore test, or troubleshooting a backup failure or alert, even for a one-line change. Hetzner Cloud servers stay with hetzner; secret handling and Infisical server maintenance stay with infisical; email delivery stays with alerts; dotfile sync stays with chezmoi.
---

# Backups: homelab services and personal data

All offsite backups use 100% symmetric AES-256 encryption through Restic (AES-256-CTR + Poly1305 with a 256-bit random password per repository, zero asymmetric/RSA wrapper) to stay resistant to "harvest now, decrypt later" attacks. Nothing machine-specific lives in this skill: Storage Box IDs, hostnames, subaccount names, repository URIs, host key fingerprints, schedules, and paths are read at run time from Infisical (`core:/homelab/reference`).

## Before anything

- Source the local Infisical pointers: `. ~/.config/infisical/core.env`. If missing, stop and ask the user.
- Read the live backup topology from `core:/homelab/reference` with the `infisical` skill's helper:

  ```sh
  bash ~/.pi/agent/skills/infisical/scripts/print-reference.sh HOMELAB_BACKUPS | jq .
  ```

- Inventory backup secrets without printing values:

  ```sh
  bash ~/.pi/agent/skills/infisical/scripts/list-secret-names.sh core main /homelab/backups
  ```

- Run Hetzner Storage Box API calls through `scripts/call-hetzner-api.sh METHOD PATH [curl args]` (needs `bash`, `infisical`, `curl`, and a logged-in user CLI session). It reads `HETZNER_API_TOKEN` from `core:/tools/hetzner` in memory, passes the bearer token via a file descriptor, prints `HTTP <code>` on stderr, and exits non-zero for status >= 400. Never print tokens or passwords.

## Non-negotiable security rules

- **Symmetric encryption only:** every offsite repository is Restic with its own 256-bit random password (`openssl rand -base64 32`). Never send a Synology Hyper Backup `.hbk` archive to cloud storage because `.hbk` client-side encryption wraps its key in RSA-2048.
- **No circular recovery dependency:** every Restic repository password (`RESTIC_PW_*` in `core:/homelab/backups`) and Infisical's server keys (`ENCRYPTION_KEY`, `AUTH_SECRET`) must also exist outside the homelab (in the user's Apple Passwords / iCloud Keychain). Whenever a new repository is created or a password is rotated, have the user save the new password there and verify the SHA-256 before finishing.
- **One subaccount, one SSH key, one password per backup scope:** each backup scope gets its own chrooted Hetzner Storage Box subaccount (`ssh_enabled: true`, `reachable_externally: true`, `webdav_enabled: false`, `samba_enabled: false`), dedicated ED25519 key, and dedicated Restic password so compromising one host cannot read or alter another repository. Keep the main Storage Box account unreachable externally with WebDAV and Samba disabled.
- **Storage Box ransomware & deletion protection:** keep delete protection enabled on the Storage Box and keep the automatic ZFS read-only snapshot plan active (daily snapshot, 14-day retention). Use Hetzner Storage Box (classic ZFS + SFTP), not S3 Object Storage, so immutable ZFS snapshots sit outside the reach of any client key.
- **On-demand read-only network mounts:** when backing up a NAS share from another host, export it read-only to that host's IP alone, mount it only inside the backup script, and unmount it in an `EXIT` trap. Never add a permanent `/etc/fstab` mount for a backup source.
- **Strict host key verification:** pin verified ED25519 host keys in `known_hosts` for both the Storage Box and the NAS. Never disable `StrictHostKeyChecking`.
- **Atomic database snapshots:** never copy a live SQLite or PostgreSQL data directory directly. Back up Vaultwarden with `sqlite3 <db> ".backup '<dest>'"` followed by `PRAGMA integrity_check` (`ok`), and back up Infisical via `pg_dump` validated with `gzip -t` and its dump-complete marker (see `~/.pi/agent/skills/infisical/references/operations.md`).

## Protected topology and monitoring

The exact list of repositories, subaccounts, scripts, timers, LaunchAgents, local mirrors, and retention policies is in `HOMELAB_BACKUPS` (`core:/homelab/reference`). The scopes are:

- **Personal NAS archives (`nas-photos`):** pulled on demand over read-only NFSv4 by Proxmox (`pve`) and pushed to its dedicated Hetzner subaccount with Restic; local copy remains on the NAS.
- **Proxmox & Vaultwarden (`pve-homelab`):** independent atomic Vaultwarden and Proxmox configuration backups, sent to Hetzner and mirrored to the NAS via atomic `tar | ssh`.
- **Proxmox guest snapshots (`pbs-datastore`):** the all-guests Proxmox Backup Server job covers changing inventories automatically. Exclude the PBS server itself to avoid backing up the datastore into itself. Store the datastore on a dedicated Synology iSCSI LUN formatted as ext4. Restrict TCP 3260 and the LUN to the backup host, block IPv6 access to the target, and require the filesystem UUID before starting PBS or copying data. Hold PBS in job-owned read-only maintenance for the encrypted Restic transfer to Hetzner. Clear that maintenance before retention, after a failed job, and at PBS startup after an interrupted boot. Get the target, mount and job details from `HOMELAB_BACKUPS`.
- **Infisical (`infisical`):** daily validated PostgreSQL dump pushed from the Mac Studio to its dedicated Hetzner subaccount and mirrored locally to the NAS via atomic `tar | ssh`.

Monitoring is split across two hosts to avoid a single point of failure: backup heartbeats and service health run on the dedicated `ops` LXC (`ops-backup-watch.timer` daily at 09:00 and `ops-health-watch.timer` every 15 min) and alert via the dedicated `alerts` LXC, while `mac-studio` runs a lightweight cross-watchdog (`local.pve-liveness-watch`, every 15 min) that alerts directly through `~/.pi/agent/skills/alerts/scripts/send-alert.sh` if Proxmox or the `alerts` LXC goes down.

## Checking status

Run these checks when the user asks whether backups are healthy or before changing a job:

```sh
# Inspect scheduled backup jobs and watchers across Proxmox, ops, alerts, and macOS
ssh pve 'systemctl list-timers "homelab-backup-*" --no-pager; pct exec 171 -- systemctl start ops-backup-watch.service && pct exec 171 -- journalctl -u ops-backup-watch.service -n 5 --no-pager'
launchctl print "gui/$(id -u)/local.infisical-offsite-backup" | grep -E 'state|last exit code'
launchctl print "gui/$(id -u)/local.pve-liveness-watch" | grep -E 'state|last exit code'
```

To inspect latest snapshots on a repo without exposing passwords, read the repository URI and password file path from `HOMELAB_BACKUPS` and run `restic -r <repo> --password-file <pw> snapshots --latest 5` on that repository's `runner_host`.

## Adding a service or personal item

Read `references/add-target.md` whenever backing up a new homelab service, LXC, database, Mac folder, or personal NAS directory. It covers deciding whether to reuse an existing repository or provision a new Hetzner subaccount, exact Hetzner API and port-23 `install-ssh-key` commands, Synology NFS/SSH quirks, Proxmox `vzdump` umask rules, and the mandatory verification steps.

## Restoring and disaster recovery

Read `references/restore.md` before running any restore, periodic restore test, ZFS snapshot recovery, or bare-metal disaster recovery. A backup change is not done until a live restore test reads back the data and verifies its integrity (hash or `PRAGMA integrity_check` / `gzip -t`).

## Platform traps

- **Hetzner API endpoint & locking:** Storage Boxes use `https://api.hetzner.com/v1/storage_boxes/<id>`, not `api.hetzner.cloud`. Creating two subaccounts back-to-back returns `HTTP 423 Locked`; poll the previous action until `status == "success"` before creating the next. Strip trailing newlines (`tr -d '\r\n'`) from subaccount passwords before sending JSON.
- **Hetzner SSH key installation:** all subaccounts connect through the main Storage Box hostname on port 23 (never rely on `<subuser>.your-storagebox.de` DNS right after creation). Hetzner's restricted shell rejects shell chaining and redirects; install keys with `ssh -T -p 23 <subuser>@<host> install-ssh-key < key.pub` (use `SSH_ASKPASS` + `SSH_ASKPASS_REQUIRE=force`, never `sftp -b`).
- **Synology NAS mirrors:** for small Restic repositories mirrored over SSH, use the atomic tar staging-and-swap procedure in `references/add-target.md`. Do not enable SFTP or rsync daemons on DSM.
- **Proxmox systemd & `vzdump`:** set `Environment=HOME=/root` and `Environment=RESTIC_CACHE_DIR=/var/cache/restic` in backup systemd services so Restic caches cleanly. Run unprivileged LXC `vzdump` inside `(umask 022 && vzdump ... --tmpdir /var/tmp ...)` and `chmod 600` outputs afterward, because `umask 077` makes `lxc-usernsexec` fail with `Permission denied`.
- **No `jq` on `pve`:** parse JSON returned from `pve` locally on macOS rather than invoking `jq` on `pve`.
