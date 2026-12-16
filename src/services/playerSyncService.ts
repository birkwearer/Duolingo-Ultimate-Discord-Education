import { Client } from "discord.js";
import { GuildSettings } from "../models/GuildSettings";
import { Player, PlayerDocument } from "../models/Player";
import { DuolingoUser } from "../types/duolingo";
import { successEmbed } from "../utils/embeds";
import { ensureDudesRole } from "../utils/dudesRole";
import { getDuolingoUserByUsername } from "./duolingoService";
import { refreshGlobalLeaderboardRanks } from "./leaderboardService";

interface ChangeSet {
  lines: string[];
}

interface CompletionSet {
  completed: boolean;
  targetXp: number | null;
}

function describeChanges(previous: any, current: DuolingoUser): ChangeSet {
  const lines: string[] = [];

  const scalarFields: Array<keyof Pick<DuolingoUser, "streak" | "total-xp">> = ["streak", "total-xp"];

  for (const key of scalarFields) {
    const before = Number(previous[key] ?? 0);
    const after = Number(current[key] ?? 0);

    if (before !== after) {
      const delta = after - before;
      const sign = delta > 0 ? "+" : "";
      lines.push(`${key}: ${before} -> ${after} (${sign}${delta})`);
    }
  }

  return { lines };
}

function detectAssignedXpCompletion(previous: any, current: DuolingoUser): CompletionSet {
  const targetXp = typeof previous.assigned_xp === "number" ? previous.assigned_xp : null;

  if (targetXp === null) {
    return { completed: false, targetXp: null };
  }

  const previousTotal = Number(previous["total-xp"] ?? 0);
  const currentTotal = Number(current["total-xp"] ?? 0);
  const completed = previousTotal <= targetXp && currentTotal > targetXp;

  return { completed, targetXp };
}

export async function announcePlayerUpdate(
  client: Client,
  player: Pick<PlayerDocument, "discord_guild_id" | "discord_username" | "duolingo_username">,
  lines: string[]
): Promise<void> {
  if (!player.discord_guild_id || lines.length === 0) {
    return;
  }

  const guildSettings = await GuildSettings.findOne({ guild_id: player.discord_guild_id }).lean();
  if (!guildSettings?.announcements_channel_id) {
    return;
  }

  const channel = await client.channels.fetch(guildSettings.announcements_channel_id);
  if (!channel?.isTextBased() || !("send" in channel)) {
    throw new Error(`Announcements channel ${guildSettings.announcements_channel_id} is unavailable.`);
  }

  const guild =
    client.guilds.cache.get(player.discord_guild_id) ??
    (await client.guilds.fetch(player.discord_guild_id));
  const dudesRole = await ensureDudesRole(guild);

  await channel.send({
    content: `<@&${dudesRole.id}>`,
    allowedMentions: { roles: [dudesRole.id] },
    embeds: [
      successEmbed(
        "DUDE Update",
        [`Player: **${player.discord_username}** (@${player.duolingo_username})`, ...lines]
          .slice(0, 20)
          .join("\n")
      )
    ]
  });
}

async function announceAssignedXpCompletion(
  client: Client,
  player: any,
  completion: CompletionSet,
  current: DuolingoUser
): Promise<void> {
  if (!player.discord_guild_id || !completion.completed || completion.targetXp === null) {
    return;
  }

  const guildSettings = await GuildSettings.findOne({ guild_id: player.discord_guild_id }).lean();
  if (!guildSettings?.announcements_channel_id) {
    return;
  }

  const channel = await client.channels.fetch(guildSettings.announcements_channel_id);
  if (!channel?.isTextBased() || !("send" in channel)) {
    return;
  }

  const guild =
    client.guilds.cache.get(player.discord_guild_id) ??
    (await client.guilds.fetch(player.discord_guild_id));
  const dudesRole = await ensureDudesRole(guild);

  await channel.send({
    content: `<@&${dudesRole.id}>`,
    allowedMentions: { roles: [dudesRole.id] },
    embeds: [
      successEmbed(
        "Assigned XP Task Completed",
        [
          `Player: **${player.discord_username}** (@${player.duolingo_username})`,
          `Target total XP: **${completion.targetXp}**`,
          `Current total XP: **${current["total-xp"]}**`,
        ].join("\n")
      )
    ]
  });
}

async function syncSinglePlayer(client: Client, player: any): Promise<void> {
  try {
    const duolingoUser = await getDuolingoUserByUsername(player.duolingo_username);
    const changes = describeChanges(player, duolingoUser);
    const completion = detectAssignedXpCompletion(player, duolingoUser);

    const setPayload: Record<string, unknown> = {
      duolingo_id: duolingoUser.id,
      duolingo_username: duolingoUser.username,
      streak: duolingoUser.streak ?? 0,
      "total-xp": duolingoUser["total-xp"] ?? 0,
      languages: duolingoUser.languages
    };

    if (completion.completed) {
      setPayload.assigned_xp = null;
    }

    await Player.updateOne(
      { _id: player._id },
      {
        $set: setPayload
      }
    );

    await announcePlayerUpdate(client, player, changes.lines);
    await announceAssignedXpCompletion(client, player, completion, duolingoUser);
  } catch (error) {
    console.error(`Failed to sync player ${player.duolingo_username}`, error);
  }
}

export async function syncAllPlayers(client: Client): Promise<void> {
  const players = await Player.find({}).lean();

  for (const player of players) {
    await syncSinglePlayer(client, player);
  }

  await refreshGlobalLeaderboardRanks();
}
