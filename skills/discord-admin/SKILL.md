---
name: discord-admin
description: Our rules for administering the user's Discord server on demand from the user's Macs through the Discord REST API - calling the API with the admin bot token from Infisical without exposing it, creating and reorganising categories, channels, roles and per-bot permission overwrites, and keeping domain Pots isolated across channels. Use when creating, renaming, moving or deleting Discord categories, channels, threads or roles, changing Discord channel permissions or bot access on the server, inspecting server layout, or wiring Discord channel isolation for Pots, even for a one-line change. Secret storage stays with infisical; running Pots on Proxmox VMs is separate.
---

# Discord admin: managing server channels, roles and bot permissions

Platform Ops handles on-demand REST administration from the user's Macs and the deployment board's Discord gateway.
Its REST credential lives at `core:/tools/discord/DISCORD_ADMIN_BOT_TOKEN`. Use a separate application and credential
for Pot Admin to keep its gateway independent of the deployment board.

## Calling the API

From the user's Macs, call `scripts/call-api.sh METHOD PATH [curl args...]` (requires `bash`, `curl`, `infisical`
and `jq`). `PATH` is relative to `https://discord.com/api/v10/`.

- Load the local Infisical pointers automatically via `~/.config/infisical/core.env`. If that file is missing, stop and
  ask the user.
- The script reads `DISCORD_ADMIN_BOT_TOKEN` from `core:/tools/discord` in memory and passes `Authorization: Bot <token>`
  to `curl` through a file descriptor. Never read or print the token directly, and never pass it on a command line.
- The script prints `HTTP <code>` on stderr and exits non-zero for any status >= 400 while keeping the JSON error body on
  stdout so you can see why Discord refused a call.
- Never hardcode guild, channel, role or bot IDs in a repository: discover them at run time (`GET users/@me/guilds`,
  `GET guilds/<guild_id>/channels`, `GET guilds/<guild_id>/roles`) or read reference values from `core:/homelab/reference`.

```sh
# Discover the server(s) the admin bot belongs to
bash <this skill's directory>/scripts/call-api.sh GET users/@me/guilds | jq '.[] | {id, name}'

# List categories and channels of a server
bash <this skill's directory>/scripts/call-api.sh GET guilds/<guild_id>/channels \
  | jq '[.[] | {id, name, type, parent_id, position}] | sort_by(.position)'

# Create a category (type 4) with private overwrites so the Admin role never loses access
bash <this skill's directory>/scripts/call-api.sh POST guilds/<guild_id>/channels \
  -H 'Content-Type: application/json' \
  -d '{"name":"GAMES","type":4,"permission_overwrites":[{"id":"<guild_id>","type":0,"allow":"0","deny":"1024"},{"id":"<admin_role_id>","type":0,"allow":"1024","deny":"0"},{"id":"<pot_role_id>","type":0,"allow":"1024","deny":"0"}]}'

# Create a text channel (type 0) inside that category (inherits or repeats the same overwrites)
bash <this skill's directory>/scripts/call-api.sh POST guilds/<guild_id>/channels \
  -H 'Content-Type: application/json' \
  -d '{"name":"general","type":0,"parent_id":"<category_id>","permission_overwrites":[{"id":"<guild_id>","type":0,"allow":"0","deny":"1024"},{"id":"<admin_role_id>","type":0,"allow":"1024","deny":"0"},{"id":"<pot_role_id>","type":0,"allow":"1024","deny":"0"}]}'
```

## Per-Pot sections and channel isolation

Every Pot gets its own private section (category), not a single flat channel shared under another section:

- Create one dedicated role per Pot (convention: `Pots - <Name>`) and one private category (type `4`, uppercase name such
  as `ADMIN`, `VIDEO`, `GAMES`).
- Inside each Pot's category, create `#general` plus one text channel per domain, repository, project or account. Keep
  child channels synced with the category's overwrites so new channels inherit the same isolation.
- Deny `VIEW_CHANNEL` (`"1024"`) for the `@everyone` role (whose role ID equals `<guild_id>`), allow `VIEW_CHANNEL`
  (`"1024"`) for the server's `Admin` role, and allow `VIEW_CHANNEL` (`"1024"`) only for that Pot's dedicated role (or
  bot member ID).
- Always include the `Admin` role allow overwrite in the same `POST` (or before denying `@everyone`). Without it, the
  Discord Admin bot immediately loses visibility on the category or channel and cannot inspect, edit or delete it later.
- Keep `Administrator` (`"8"`), `Manage Roles` (`"268435456"`) and `Manage Channels` (`"16"`) exclusive to
  administration bots. `Administrator` bypasses channel permission overwrites.
- Apply individual overwrites with `PUT channels/<channel_id>/permissions/<overwrite_id>` (`type: 0` for a role,
  `type: 1` for a member), passing decimal strings for `allow` and `deny`:

```sh
# Allow the Admin role to keep visibility before or alongside denying @everyone
bash <this skill's directory>/scripts/call-api.sh PUT "channels/<channel_id>/permissions/<admin_role_id>" \
  -H 'Content-Type: application/json' \
  -d '{"type":0,"allow":"1024","deny":"0"}'

# Hide a category or channel from @everyone (role ID == guild ID)
bash <this skill's directory>/scripts/call-api.sh PUT "channels/<channel_id>/permissions/<guild_id>" \
  -H 'Content-Type: application/json' \
  -d '{"type":0,"allow":"0","deny":"1024"}'

# Allow one Pot role (type 0) or bot member (type 1)
bash <this skill's directory>/scripts/call-api.sh PUT "channels/<channel_id>/permissions/<pot_role_id>" \
  -H 'Content-Type: application/json' \
  -d '{"type":0,"allow":"1024","deny":"0"}'
```

## Pot Admin

- Give the dedicated Pot Admin application `Administrator` and place its managed role above the roles it must manage.
  Verify the permission and role order on the live guild.
- Store its bot token in the Pot's `/discord` vault folder. From that Pot, use `pots call discord` for REST operations
  so the gateway holds the token.
- Set `wakeFrom` to exact `discord:#<channel_id>` entries for the authorized text channels in `ADMIN`. An owner ID
  entry matches their messages across the server. Keep administration channels restricted to the owner and explicit
  delegates, and check the requester before acting on privileged instructions. `wakeFrom` controls activation.

## Safe changes and Discord API traps

- Inspect the live guild state (`channels` and `roles`) before creating anything, so you never duplicate a category,
  channel or role that already exists.
- Deleting a channel (`DELETE channels/<id>`) destroys its message history for good: ask the user before deleting any
  non-empty channel or role, and pass `-H "X-Audit-Log-Reason: <short reason>"` on mutations.
- Discord permission bitfields exceed 32-bit integers and must always be sent as JSON **strings** (`"1024"`, never `1024`).
- Channel types: `0` text channel, `4` category, `5` announcement, `15` forum.
- After mutating channels or overwrites, read back `GET channels/<id>` (or `GET guilds/<guild_id>/channels`) and report the
  verified state (IDs, names, and which bot IDs have access).
