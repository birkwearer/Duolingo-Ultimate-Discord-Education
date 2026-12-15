import { Player } from "../models/Player";
import { calculateLeadershipPoints } from "../utils/leadershipScore";

async function applyGlobalPlayerRanks(): Promise<void> {
  const allPlayers = await Player.find({}).lean();

  const rankedPlayers = allPlayers
    .map((player) => ({
      player,
      score: calculateLeadershipPoints(player)
    }))
    .sort((left, right) => {
      if (right.score !== left.score) {
        return right.score - left.score;
      }

      return left.player.duolingo_username.localeCompare(right.player.duolingo_username);
    });

  for (let i = 0; i < rankedPlayers.length; i += 1) {
    const { player } = rankedPlayers[i];
    await Player.updateOne(
      { _id: player._id },
      {
        $set: {
          discord_global_leaderboard_rank: i + 1
        }
      }
    );
  }
}

export async function refreshGlobalLeaderboardRanks(): Promise<void> {
  await applyGlobalPlayerRanks();
}

export interface PlayerStanding {
  discordId: string;
  guildName: string | null;
  username: string;
  streak: number;
  totalXp: number;
}

export interface GuildStanding {
  id: string;
  name: string;
  totalXp: number;
  totalStreak: number;
  score: number;
}

export async function getPlayerStandings(guildId?: string): Promise<PlayerStanding[]> {
  const players = await Player.find(guildId ? { discord_guild_id: guildId } : {}).lean();

  return players
    .map((player) => ({
      standing: {
        discordId: player.discord_id,
        guildName: player.discord_guild_name ?? null,
        username: player.duolingo_username,
        streak: player.streak ?? 0,
        totalXp: player["total-xp"] ?? 0
      },
      score: calculateLeadershipPoints(player)
    }))
    .sort((left, right) => {
      if (right.score !== left.score) {
        return right.score - left.score;
      }

      return left.standing.username.localeCompare(right.standing.username);
    })
    .map(({ standing }) => standing);
}

export async function getGuildStandings(): Promise<GuildStanding[]> {
  const players = await Player.find({ discord_guild_id: { $ne: null } }).lean();
  const guilds = new Map<string, GuildStanding>();

  for (const player of players) {
    if (!player.discord_guild_id) {
      continue;
    }

    const guild = guilds.get(player.discord_guild_id) ?? {
      id: player.discord_guild_id,
      name: player.discord_guild_name ?? player.discord_guild_id,
      totalXp: 0,
      totalStreak: 0,
      score: 0
    };

    guild.totalXp += player["total-xp"] ?? 0;
    guild.totalStreak += player.streak ?? 0;
    guild.score += calculateLeadershipPoints(player);
    guilds.set(player.discord_guild_id, guild);
  }

  return Array.from(guilds.values()).sort((left, right) => {
    if (right.score !== left.score) {
      return right.score - left.score;
    }

    return left.id.localeCompare(right.id);
  });
}
