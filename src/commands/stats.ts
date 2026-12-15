import { ChatInputCommandInteraction, MessageFlags, SlashCommandBuilder } from "discord.js";
import { Player } from "../models/Player";
import { SlashCommand } from "../types/command";
import { errorEmbed } from "../utils/embeds";
import { calculateLeadershipPoints } from "../utils/leadershipScore";

async function getGuildGlobalRank(guildId: string | null): Promise<number | null> {
  if (!guildId) {
    return null;
  }

  const players = await Player.find({ discord_guild_id: { $ne: null } }).lean();

  const guildScores = Array.from(
    players.reduce((map, player) => {
      if (!player.discord_guild_id) {
        return map;
      }

      const current = map.get(player.discord_guild_id) ?? 0;
      map.set(player.discord_guild_id, current + calculateLeadershipPoints(player));
      return map;
    }, new Map<string, number>())
  )
    .map(([id, score]) => ({ id, score }))
    .sort((left, right) => {
      if (right.score !== left.score) {
        return right.score - left.score;
      }

      return left.id.localeCompare(right.id);
    });

  const index = guildScores.findIndex((item) => item.id === guildId);
  if (index === -1) {
    return null;
  }

  return index + 1;
}

export const statsCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("stats")
    .setDescription("Show your linked Duolingo player stats")
    .addUserOption((option) =>
      option
        .setName("user")
        .setDescription("Optional Discord user to view stats for")
        .setRequired(false)
    ),

  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    const user = interaction.options.getUser("user") ?? interaction.user;

    const player = await Player.findOne({ discord_id: user.id }).lean();

    if (!player) {
      await interaction.reply({
        flags: MessageFlags.Ephemeral,
        embeds: [errorEmbed("This user has not linked a Duolingo account yet.")]
      });
      return;
    }

    const guildGlobalRank = await getGuildGlobalRank(player.discord_guild_id ?? null);
    const leadershipPoints = calculateLeadershipPoints(player);

    const languages = (player.languages ?? [])
      .slice(0, 5)
      .map((language) => `${language.language_string} (${language.points.toLocaleString()} XP)`)
      .join("\n");

    await interaction.reply({
      embeds: [
        {
          color: 0x58cc02,
          title: `[${player.discord_guild_name ?? ""}] ${player.duolingo_username}`,
          thumbnail: { url: user.displayAvatarURL() },
          fields: [
            {
              name: `🔥${player.streak.toLocaleString()} days ⚡️${Number(player["total-xp"] ?? 0).toLocaleString()} XP`,
              value: ``,
              inline: false
            },
            {
              name: "Player Rank",
              value: player.discord_global_leaderboard_rank
                ? `#${player.discord_global_leaderboard_rank}`
                : "Unranked",
              inline: true
            },
            {
              name: "Guild Rank",
              value: guildGlobalRank ? `#${guildGlobalRank}` : "Unranked",
              inline: true
            },
            {
              name: "Languages",
              value: languages || "No languages data",
              inline: false
            }
          ]
        }
      ]
    });
  }
};
