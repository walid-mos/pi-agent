---
name: discord-admin
description: Our rules for administering the user's Discord server on demand from the user's Macs through the Discord REST API - calling the API with the admin bot token from Infisical without exposing it, creating and reorganising categories, channels, roles and per-bot permission overwrites, and keeping domain Pots isolated across channels. Use when creating, renaming, moving or deleting Discord categories, channels, threads or roles, changing Discord channel permissions or bot access on the server, inspecting server layout, or wiring Discord channel isolation for Pots, even for a one-line change. Secret storage stays with infisical; running Pots on Proxmox VMs is separate.
---

# Discord admin: managing server channels, roles and bot permissions

The Discord Admin bot is an on-demand REST tool used only from the user's Macs. It has no running daemon and no Pot VM:
its token lives in Infisical (`core:/tools/discord/DISCORD_ADMIN_BOT_TOKEN`), which only the user's own session can read.

## Calling the API

Every Discord REST call goes through `scripts/call-api.sh METHOD PATH [curl args...]` (requires `bash`, `curl`, `infisical`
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

# Create a category (type 4) or text channel (type 0)
bash <this skill's directory>/scripts/call-api.sh POST guilds/<guild_id>/channels \
  -H 'Content-Type: application/json' \
  -d '{"name":"nextnode","type":0,"parent_id":"<category_id>"}'
```

## Channel isolation for domain bots

Domain Pots (`nextnode`, `perso`, `accor`) share one Discord server only when channel permissions keep them strictly apart:

- Deny `VIEW_CHANNEL` (`"1024"`) for the `@everyone` role (whose role ID equals `<guild_id>`) on every private domain
  category or channel, and grant an explicit allow overwrite only to the intended domain bot's role (or member ID).
- Never grant `Administrator` (`"8"`), `Manage Roles` (`"268435456"`) or `Manage Channels` (`"16"`) to a domain Pot bot:
  `Administrator` bypasses every channel deny overwrite, breaking domain isolation.
- Apply overwrites with `PUT channels/<channel_id>/permissions/<overwrite_id>` (`type: 0` for a role, `type: 1` for a
  member), passing decimal strings for `allow` and `deny`:

```sh
# Hide a channel from @everyone (role ID == guild ID)
bash <this skill's directory>/scripts/call-api.sh PUT "channels/<channel_id>/permissions/<guild_id>" \
  -H 'Content-Type: application/json' \
  -d '{"type":0,"allow":"0","deny":"1024"}'

# Allow one domain bot (member overwrite, type 1) to view, send and manage threads there
bash <this skill's directory>/scripts/call-api.sh PUT "channels/<channel_id>/permissions/<bot_user_id>" \
  -H 'Content-Type: application/json' \
  -d '{"type":1,"allow":"395137059904","deny":"0"}'
```

## Safe changes and Discord API traps

- Inspect the live guild state (`channels` and `roles`) before creating anything, so you never duplicate a category,
  channel or role that already exists.
- Deleting a channel (`DELETE channels/<id>`) destroys its message history for good: ask the user before deleting any
  non-empty channel or role, and pass `-H "X-Audit-Log-Reason: <short reason>"` on mutations.
- Discord permission bitfields exceed 32-bit integers and must always be sent as JSON **strings** (`"1024"`, never `1024`).
- Channel types: `0` text channel, `4` category, `5` announcement, `15` forum.
- After mutating channels or overwrites, read back `GET channels/<id>` (or `GET guilds/<guild_id>/channels`) and report the
  verified state (IDs, names, and which bot IDs have access).
