# Restoring data and disaster recovery

## Contents

- Read repository coordinates first
- Restore personal files (selective or full)
- Restore Vaultwarden
- Restore Infisical
- Restore a Proxmox guest or host configuration
- Recover from Hetzner ZFS read-only snapshots
- Bare-metal disaster recovery (lost machine and SSH keys)

## Read repository coordinates first

Load the current repository URIs, subaccount usernames, Storage Box host, host key fingerprints, local mirror paths, and password file paths from Infisical:

```sh
bash ~/.pi/agent/skills/infisical/scripts/print-reference.sh HOMELAB_BACKUPS | jq .
```

If Infisical itself is down, retrieve `RESTIC_PW_*` (and `ENCRYPTION_KEY` / `AUTH_SECRET`) from the user's Apple Passwords and the Storage Box hostname/subaccount list from the Hetzner Cloud Console.

For every Restic command targeting Hetzner over SFTP, always pin port 23 and `StrictHostKeyChecking=yes`:

```sh
SFTP_OPT="sftp.command=ssh -p 23 -i <ssh_key> -o UserKnownHostsFile=<known_hosts> -o StrictHostKeyChecking=yes -o BatchMode=yes <subuser>@<storage_box_host> -s sftp"
```

When using a NAS mirror of `pve-homelab` or `infisical`, copy the mirror directory to a temporary local path and pass `-r <local_copy>` to Restic. The encrypted Restic copy of `pbs-datastore` is on Hetzner.

## Restore personal files (selective or full)

1. List snapshots and locate the exact path inside the snapshot:

   ```sh
   restic -o "$SFTP_OPT" -r "<remote_repo>" --password-file "<pw_file>" snapshots
   restic -o "$SFTP_OPT" -r "<remote_repo>" --password-file "<pw_file>" ls latest | grep -i "<pattern>"
   ```

2. Restore into a **new temporary directory** first (never directly over live user data):

   ```sh
   restic -o "$SFTP_OPT" -r "<remote_repo>" --password-file "<pw_file>" \
     restore latest --include "<exact/path>" --target /tmp/restore-check
   ```

3. Verify file count, sizes, and content (or SHA-256), then copy into the live destination only after confirmation.

## Restore Vaultwarden

1. Use `restic ls` to find the `vaultwarden` directory in the selected `pve-homelab` snapshot. Restore that exact path into a fresh staging directory (`umask 077`, e.g. `/tmp/vw-restore`):

   ```sh
   restic -o "$SFTP_OPT" -r "<pve_homelab_repo>" --password-file "<pw_file>" \
     restore latest --include "<vaultwarden_path_in_snapshot>" --target /tmp/vw-restore
   ```

2. Verify the restored SQLite database before touching the container:

   ```sh
   sqlite3 /tmp/vw-restore/.../vaultwarden/db.sqlite3 "PRAGMA integrity_check;"
   sqlite3 /tmp/vw-restore/.../vaultwarden/db.sqlite3 "SELECT count(*) FROM users; SELECT count(*) FROM ciphers;"
   ```

   Also confirm `rsa_key.pem` and `attachments/` are present.
3. Stop Vaultwarden inside its LXC (`pct exec <vaultwarden_ctid> -- systemctl stop vaultwarden`), back up the current data directory aside, remove stale `db.sqlite3-wal` and `db.sqlite3-shm` files, copy `db.sqlite3`, `rsa_key.pem`, and `attachments/` back with original ownership and permissions, then start Vaultwarden.
4. Verify `curl -fsS "<vaultwarden_alive_url>"` returns HTTP 200 and remove `/tmp/vw-restore` (`shred -u` on key files).

## Restore Infisical

1. Restore the latest `infisical` snapshot (from its Hetzner subaccount or the NAS mirror copy) into a `umask 077` temporary directory:

   ```sh
   restic -o "$SFTP_OPT" -r "<infisical_repo>" --password-file "<pw_file>" restore latest --target "$d"
   ```

2. Validate the `.sql.gz` archive before loading it:
   - `gzip -t "$dump"` exits 0.
   - `gzip -dc "$dump" | tail -n 8` contains the PostgreSQL dump-complete marker.
3. Follow `~/.pi/agent/skills/infisical/references/operations.md` for the restore procedure: load into a fresh PostgreSQL volume with `psql -q -v ON_ERROR_STOP=1 -U infisical infisical`, supply the saved `ENCRYPTION_KEY` and `AUTH_SECRET` from Apple Passwords (without `ENCRYPTION_KEY`, restored secrets cannot be decrypted), and verify one secret's SHA-256 against expectations before destroying temporary files with `rm -P`.

## Restore a Proxmox guest or host configuration

- **VM or LXC from PBS:** in Proxmox, open the PBS storage's Backups tab, select the snapshot and restore to a spare guest ID. For an isolated test, disable start on boot and disconnect all network interfaces before starting the copy. Verify the restored files or application data before cutover.
- **Lost Proxmox host with a surviving PBS disk:** fence the old host, revoke its initiator ACL in SAN Manager, and grant the replacement initiator access to the existing LUN recorded in `HOMELAB_BACKUPS`. Update the NAS firewall for the replacement host. Mount the existing ext4 filesystem by UUID and register its directory using the installed PBS version's datastore reuse option. Verify PBS ownership and filesystem identity before starting the service.
- **Lost PBS datastore:** restore the `pbs-datastore` Restic snapshot into an empty staging directory using `restic restore --verify`. The restored datastore includes `.chunks`, VM and container indexes, and snapshot manifests. Install PBS on the recovery host, preserve the datastore's ownership for that instance, and examine `proxmox-backup-manager datastore create --help` for the installed version's reuse option before registering the restored directory. Verify the datastore in PBS and restore a guest under a spare ID before switching production storage.
- **Historical LXC archive:** if the required snapshot predates PBS, look for a `vzdump` archive in `pve-homelab` and restore it from staging:

  ```sh
  pct restore <ctid> /var/tmp/lxc-restore/.../vzdump-lxc-<ctid>-*.tar.zst --storage local-lvm
  ```

  Inspect static IP, gateway, and unprivileged settings in `/etc/pve/lxc/<ctid>.conf` before starting the container, then clean up `/var/tmp/lxc-restore`.
- **Host configs (`/etc/pve`):** restore into a temporary directory and diff individual config files before copying; never overwrite the live `/etc/pve` pmxcfs tree wholesale.

## Recover from Hetzner ZFS read-only snapshots

If a compromised host deletes or corrupts a Restic repository on Hetzner, the Storage Box's automatic daily ZFS snapshots remain read-only and intact for up to 14 days.

1. Revoke or disable the compromised subaccount immediately in the Hetzner Cloud Console (or via `scripts/call-hetzner-api.sh` if the Mac Studio is clean).
2. Connect with a clean key (or temporarily enable external SSH on a recovery subaccount pointed at the Storage Box root) and inspect `.zfs/snapshot/` inside the Storage Box.
3. Point Restic (`--no-lock` because the ZFS snapshot tree is read-only) at `.zfs/snapshot/<timestamp>/<subaccount-home>/restic-<scope>` to restore directly into a clean destination:

   ```sh
   restic -o "$SFTP_OPT" --no-lock -r "sftp:<user>@<storage_box_host>:.zfs/snapshot/<snap>/<home>/restic-<scope>" \
     --password-file "<pw_file>" restore latest --target <clean_target>
   ```

4. Create a fresh subaccount, fresh SSH key, and fresh Restic repository once the compromise is cleaned up, and rotate all exposed passwords.

## Bare-metal disaster recovery (lost machine and SSH keys)

SSH keys on `pve` and `mac-studio` are machine-local and are **not** required to recover data from Hetzner:

1. On any clean machine with `restic` installed, sign in to the **Hetzner Cloud Console** (with the user's account + 2FA) and open the Storage Box.
2. Reset the password of the needed subaccount — or install a newly generated ED25519 public key via `ssh -p 23 <subuser>@<host> install-ssh-key`.
3. Copy the matching `RESTIC_PW_*` (and `ENCRYPTION_KEY` / `AUTH_SECRET` for Infisical) from **Apple Passwords** into a `0600` temporary file.
4. Run `restic restore` directly from Hetzner (restore Infisical first to recover all other homelab secrets and `HOMELAB_BACKUPS`, then Vaultwarden, then the Proxmox guest datastore and personal NAS archives).
5. Destroy temporary password files with `rm -P` / `shred -u` once restored.
