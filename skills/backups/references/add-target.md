# Adding a service or personal item to backup

## Contents

- Decide the repository scope
- Provision a new isolated repository (when needed)
- Add a personal folder on the Synology NAS
- Add a personal folder on macOS
- Add a homelab service or Proxmox LXC
- Update topology, monitoring, and off-homelab recovery

## Decide the repository scope

Read `HOMELAB_BACKUPS` (`bash ~/.pi/agent/skills/infisical/scripts/print-reference.sh HOMELAB_BACKUPS | jq .`) first.

- **Reuse `pve-homelab`** when adding another Proxmox LXC or homelab service running on `pve` (same trust zone, same `runner_host`, daily + weekly schedule).
- **Reuse `nas-photos`** only when adding content inside the NAS share already covered by `HOMELAB_BACKUPS.repos["nas-photos"]`.
- **Create a new isolated repository + Hetzner subaccount** when backing up another NAS share, a personal folder from macOS (documents, projects, archives), or a service hosted on a separate machine/trust zone. Never mix two hosts' credentials on one subaccount.

## Provision a new isolated repository (when needed)

1. **Generate credentials without printing them** (in a `mktemp -d` with `umask 077` and an `EXIT` trap that destroys temp files with `rm -P` on macOS or `shred -u` on Linux):
   - Restic 256-bit password: `openssl rand -base64 32 | tr -d '\r\n' > "$d/restic.pw"`
   - Subaccount password: `openssl rand -base64 24 | tr -d '\r\n' > "$d/sub.pw"`
   - Store both in Infisical `core:/homelab/backups` (`RESTIC_PW_<SCOPE>` and `HETZNER_SUB_<SCOPE>_PASSWORD`) with `bash ~/.pi/agent/skills/infisical/scripts/write-secret.sh create "$INFISICAL_CORE_ID" main /homelab/backups <NAME> < "$d/<file>"`.
2. **Create the chrooted subaccount** via `scripts/call-hetzner-api.sh`:
   - `POST storage_boxes/<id>/subaccounts` with JSON:
     `{"home_directory":"<scope>","password":"<from sub.pw>","description":"<scope>","access_settings":{"reachable_externally":true,"ssh_enabled":true,"samba_enabled":false,"webdav_enabled":false,"readonly":false}}`.
   - Wait until the returned `action.id` reaches `status == "success"` (`GET storage_boxes/actions/<action_id>`) before sending another write request (otherwise the API returns `HTTP 423 Locked`).
   - Record the new subaccount `id` and `username` (`<main_user>-subN`).
3. **Generate and install a dedicated ED25519 SSH key** on the `runner_host`:
   - `ssh-keygen -t ed25519 -N "" -C "<scope>@<runner_host>" -f <key_path>` (`0600`).
   - Pin the Storage Box ED25519 host key from `HOMELAB_BACKUPS.storage_box.host_key_ed25519_sha256` into `known_hosts` (verify `ssh-keygen -lf` matches before writing).
   - Install the public key on port 23 using `SSH_ASKPASS` (`SSH_ASKPASS_REQUIRE=force`, temporary `0700` askpass script reading `sub.pw`, destroyed on exit):

     ```sh
     DISPLAY=none SSH_ASKPASS="$d/askpass.sh" SSH_ASKPASS_REQUIRE=force \
       ssh -T -p 23 -o PreferredAuthentications=password -o PubkeyAuthentication=no \
       -o UserKnownHostsFile=<known_hosts> -o StrictHostKeyChecking=yes \
       "<subuser>@<storage_box_host>" install-ssh-key < "<key_path>.pub"
     ```

   - Verify passwordless SSH works with `-o BatchMode=yes -i <key_path>` (running `ls` returns cleanly).
4. **Copy the Restic password file** (`0600`) to the `runner_host` and compare SHA-256 hashes with Infisical.
5. **Initialize the Restic repository** on the `runner_host`:
   - Pass `-o sftp.command="ssh -p 23 -i <key_path> -o UserKnownHostsFile=<known_hosts> -o StrictHostKeyChecking=yes -o BatchMode=yes <subuser>@<storage_box_host> -s sftp"`.
   - Run `restic -r "sftp:<subuser>@<storage_box_host>:restic-<scope>" --password-file <pw_file> init`.
   - If the scope needs a local NAS mirror (recommended for critical services and small/medium personal items), also initialize a local Restic repository and mirror it onto `HOMELAB_BACKUPS.nas.mirror_root/<scope>` with an atomic `tar | ssh` swap:

     ```sh
     tar -cf - -C "$LOCAL_REPO" . | ssh -i "$NAS_KEY" -o UserKnownHostsFile="$KNOWN_HOSTS" -o StrictHostKeyChecking=yes "$NAS_TARGET" '
       set -euo pipefail
       dst="<mirror_root>/<scope>"
       tmp="${dst}.tmp.$$"
       rm -rf "$tmp" && mkdir -p "$tmp"
       tar -xf - -C "$tmp"
       rm -rf "${dst}.old"
       [ -d "$dst" ] && mv "$dst" "${dst}.old"
       mv "$tmp" "$dst"
       rm -rf "${dst}.old"
     '
     ```

## Add a personal folder on the Synology NAS

- **Export read-only over NFSv4** strictly to `pve`'s LAN IP using DSM WebAPI on the NAS (`SYNO.Core.FileServ.NFS.SharePrivilege`, `method=save`, `privilege: "ro"`, `root_squash: "root"`, `security_flavor: {"sys":true,"kerberos":false,"kerberos_integrity":false,"kerberos_privacy":false}`).
- **Verify read-only enforcement** from `pve`: mount with `-o ro,soft,timeo=30,retrans=3,noatime`, confirm creating a file fails with `Read-only file system`, then unmount.
- **Mount only during the backup script** with `trap cleanup EXIT` that runs `umount` (falling back to `umount -l` only if busy and logging a warning).
- **Standard excludes** for NAS shares: `#recycle`, `@eaDir`, `.DS_Store`, `._*`.

## Add a personal folder on macOS

- Run Restic directly from the Mac (`mac-studio`) using a dedicated LaunchAgent (`~/Library/LaunchAgents/local.<scope>-backup.plist`) with `EnvironmentVariables.PATH` containing `/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin`.
- Store the script and `0600` password file under `~/.config/homelab-backup/`.
- Standard excludes for personal macOS folders: `.DS_Store`, `._*`, `node_modules`, `.git/objects/pack/*.tmp`, caches, and Trash.
- On failure, call `~/.pi/agent/skills/alerts/scripts/send-alert.sh --severity error --source <scope>-backup ...` as the `alerts` skill requires.

## Add a homelab service or Proxmox LXC

- **Stateless or config-only LXC on `pve`:** add its CTID to the weekly `vzdump` list in `/usr/local/sbin/backup-pve-homelab.sh`. Keep `vzdump` inside `(umask 022 && vzdump ... --mode snapshot --compress zstd --tmpdir /var/tmp ...)` and `chmod 600` the output archives.
- **Database-backed service (SQLite, PostgreSQL, etc.):** add a dedicated atomic dump step before Restic runs:
  - SQLite: `sqlite3 <db> ".backup '<staging>/db.sqlite3'"` + verify `sqlite3 '<staging>/db.sqlite3' 'PRAGMA integrity_check;'` equals `ok`. Also back up any signing keys, encryption keys, attachments, and systemd/container definitions.
  - PostgreSQL: `pg_dump` compressed with `gzip`, verified with `gzip -t` and end-of-dump marker check in the last 8 lines.
- **Services outside `pve`:** give the host its own subaccount, SSH key, and Restic password rather than pulling over SSH as root from another host.

## Update topology, monitoring, and off-homelab recovery

Every new backup target is finished only when all five checks pass:

- [ ] **Initial backup ran cleanly** and `restic snapshots` shows the new snapshot on Hetzner (and NAS mirror if configured).
- [ ] **Live restore test succeeded** from Hetzner into a temporary directory, with integrity verified (file SHA-256 comparison, `PRAGMA integrity_check`, or `gzip -t`), then cleaned up.
- [ ] **`HOMELAB_BACKUPS` updated** in `core:/homelab/reference` (`write-secret.sh update`) with the new repository entry.
- [ ] **Watcher updated** (`~/.config/homelab-backup/watch-backups.sh` on `mac-studio`) so snapshot freshness and job health are checked daily, then run `watch-backups.sh` and confirm `OK`.
- [ ] **Off-homelab recovery updated:** if a new `RESTIC_PW_*` (or service encryption key) was created, ask the user to store it in Apple Passwords and confirm before closing.
