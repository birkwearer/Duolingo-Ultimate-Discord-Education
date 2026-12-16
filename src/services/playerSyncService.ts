import { Client, EmbedBuilder } from "discord.js";
import { Types } from "mongoose";
import { GuildSettings } from "../models/GuildSettings";
import { Player, PlayerDocument } from "../models/Player";
import { DuolingoUser } from "../types/duolingo";
import { successEmbed } from "../utils/embeds";
import { getDuolingoUserByUsername } from "./duolingoService";
import { refreshGlobalLeaderboardRanks } from "./leaderboardService";

interface ChangeSet {
  lines: string[];
}

interface CompletionSet {
  completed: boolean;
  targetXp: number | null;
}

type SyncPlayer = PlayerDocument & { _id: Types.ObjectId };

function describeChanges(previous: PlayerDocument, current: DuolingoUser): ChangeSet {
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

function detectAssignedXpCompletion(previous: PlayerDocument, current: DuolingoUser): CompletionSet {
  const targetXp = typeof previous.assigned_xp === "number" ? previous.assigned_xp : null;

  if (targetXp === null) {
    return { completed: false, targetXp: null };
  }

  const previousTotal = Number(previous["total-xp"] ?? 0);
  const currentTotal = Number(current["total-xp"] ?? 0);
  const completed = previousTotal <= targetXp && currentTotal > targetXp;

  return { completed, targetXp };
}

async function sendGuildUpdates(client: Client, guildId: string, embeds: EmbedBuilder[]): Promise<void> {
  if (embeds.length === 0) {
    return;
  }

  const guildSettings = await GuildSettings.findOne({ guild_id: guildId }).lean();
  if (!guildSettings?.announcements_channel_id) {
    return;
  }

  const channel = await client.channels.fetch(guildSettings.announcements_channel_id);
  if (!channel?.isTextBased() || !("send" in channel)) {
    throw new Error(`Announcements channel ${guildSettings.announcements_channel_id} is unavailable.`);
  }

  const batches: EmbedBuilder[][] = [];
  let batch: EmbedBuilder[] = [];
  let batchLength = 0;
  for (const embed of embeds) {
    if (batch.length > 0 && (batch.length === 10 || batchLength + embed.length > 6000)) {
      batches.push(batch);
      batch = [];
      batchLength = 0;
    }
    batch.push(embed);
    batchLength += embed.length;
  }
  batches.push(batch);

  const failures: unknown[] = [];
  for (const group of batches) {
    try {
      await channel.send({
        allowedMentions: { parse: [] },
        embeds: group
      });
    } catch (error) {
      failures.push(error);
    }
  }
  if (failures.length > 0) {
    throw new AggregateError(failures, `Failed to send updates for guild ${guildId}.`);
  }
}

function playerUpdateEmbed(
  player: Pick<PlayerDocument, "discord_username" | "duolingo_username">,
  lines: string[]
): EmbedBuilder {
  return successEmbed(
    "DUDE Update",
    [`Player: **${player.discord_username}** (@${player.duolingo_username})`, ...lines]
      .slice(0, 20)
      .join("\n")
  );
}

export async function announcePlayerUpdate(
  client: Client,
  player: Pick<PlayerDocument, "discord_guild_id" | "discord_username" | "duolingo_username">,
  lines: string[]
): Promise<void> {
  if (player.discord_guild_id && lines.length > 0) {
    await sendGuildUpdates(client, player.discord_guild_id, [playerUpdateEmbed(player, lines)]);
  }
}

async function syncSinglePlayer(player: SyncPlayer): Promise<EmbedBuilder[]> {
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

    const embeds: EmbedBuilder[] = [];
    if (changes.lines.length > 0) {
      embeds.push(playerUpdateEmbed(player, changes.lines));
    }
    if (completion.completed && completion.targetXp !== null) {
      embeds.push(successEmbed(
        "Assigned XP Task Completed",
        [
          `Player: **${player.discord_username}** (@${player.duolingo_username})`,
          `Target total XP: **${completion.targetXp}**`,
          `Current total XP: **${duolingoUser["total-xp"]}**`
        ].join("\n")
      ));
    }
    return embeds;
  } catch (error) {
    console.error(`Failed to sync player ${player.duolingo_username}`, error);
    return [];
  }
}

export async function syncAllPlayers(client: Client): Promise<void> {
  const players = await Player.find({}).lean();
  const guildUpdates = new Map<string, EmbedBuilder[]>();

  for (const player of players) {
    const embeds = await syncSinglePlayer(player);
    if (player.discord_guild_id && embeds.length > 0) {
      const updates = guildUpdates.get(player.discord_guild_id) ?? [];
      updates.push(...embeds);
      guildUpdates.set(player.discord_guild_id, updates);
    }
  }

  for (const [guildId, embeds] of guildUpdates) {
    try {
      await sendGuildUpdates(client, guildId, embeds);
    } catch (error) {
      console.error(`Failed to announce player updates in guild ${guildId}`, error);
    }
  }

  await refreshGlobalLeaderboardRanks();
}
