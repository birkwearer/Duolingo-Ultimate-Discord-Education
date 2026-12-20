# Duolingo Ultimate Discord Education

A TypeScript Discord bot that links Duolingo accounts, stores player data in MongoDB, and tracks guild/global leaderboard progress.

## Features

- `/link` connects a Discord user to a Duolingo account. Banned Discord and Duolingo accounts cannot link.
- `/join` adds a linked player to the server leaderboard, assigns the DUDES role, and announces their join without a ping if an announcements channel is configured; `/leave` removes them from the leaderboard.
- The bot creates or reuses a green, mentionable DUDES role when it joins a server.
- `/nudge` offers four buttons that post encouragements mentioning DUDES in the current channel. Each person can send one nudge every 24 hours across all servers; the cooldown persists across restarts. Edit the messages in `NUDGE_BUTTONS` in `src/commands/nudge.ts`.
- `/settings` lets server admins configure the announcements channel.
- `/assign-xp` lets server admins assign an XP target to all joined players and announces it to DUDES.
- `/stats` shows a linked player's data, avatar, player global rank, and guild global rank.
- `/leaderboard player`, `/leaderboard guild`, and `/leaderboard global-guild` show paginated global player, server player, and global server rankings. Eligible users can jump to their rank.
- Automatic sync polls Duolingo and groups each server's XP changes and assigned-task updates in the configured channel without pinging members or roles. XP increases also show a streak increase when both occur together.
- Terminal commands can ban linked accounts or free a Duolingo account while keeping its Discord user banned.

All interaction and update embeds use color `#58cc02`.

## Data Model

`Player` documents include:

- `discord_id`
- `discord_username`
- `duolingo_id`
- `duolingo_username`
- `discord_guild_id`
- `discord_guild_name`
- `discord_guild_owner`
- `discord_global_leaderboard_rank`
- `streak`
- `assigned_xp`
- `total-xp`
- `languages[]`

## Setup

Requires Node.js 20.19.0 or later.

1. Install dependencies:

```bash
npm install
```

2. Create `.env` and set values:

- `DISCORD_TOKEN`
- `DISCORD_CLIENT_ID`
- `DISCORD_GUILD_ID` (required for `npm run guild`)
- `MONGODB_URI`
- Optional: `DUOLINGO_API_BASE_URL`
- Optional: `DUOLINGO_SYNC_INTERVAL_MINUTES`

3. Register slash commands:

```bash
npm run guild   # instant, single guild (DISCORD_GUILD_ID)
npm run global  # all guilds (can take time to propagate)
```

4. Run in development:

```bash
npm run dev
```

5. Build and run production:

```bash
npm run build
npm start
```

### Running with PM2

With PM2 installed globally and `.env` configured, build and start the bot:

```bash
npm run build
pm2 start ecosystem.config.js
```

PM2 runs one instance and restarts it if it exits. Rebuild and restart after code
changes:

```bash
npm run build
pm2 restart ecosystem.config.js --update-env
```

Use `pm2 logs dude` to view logs, `pm2 status` to check the process, and
`pm2 stop dude` to stop it.

To restore the process after a machine reboot, run `pm2 startup`, follow the
command it prints for your system, then run `pm2 save`.

## Banning a player

Run `npm run ban -- <username-or-id>` in the terminal with `MONGODB_URI` configured.
The argument can be a linked player's Discord or Duolingo username or ID; ambiguous
matches are rejected. The command stores both account IDs and the Duolingo username
in the ban list, then deletes the player record and refreshes the leaderboard ranks.

To allow the Duolingo account to be linked again while keeping the Discord user
banned, run `npm run free -- <Discord-ID-or-Duolingo-username-or-ID>`. Discord
usernames are not stored in ban records, so use the Discord ID instead. Freeing
an account requires MongoDB 5.0 or later and updates the legacy Duolingo ID index
to a sparse unique index. Deploy the updated bot and stop older bot processes
before running this command.

## Duolingo API

The bot calls Duolingo’s unofficial API directly. For a community-maintained API reference, see:
https://github.com/igorskh/duolingo-api
