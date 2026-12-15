import { ChatInputCommandInteraction, MessageFlags, SlashCommandBuilder } from "discord.js";
import { Banned } from "../models/Banned";
import { Player } from "../models/Player";
import { getDuolingoUserByUsername } from "../services/duolingoService";
import { refreshGlobalLeaderboardRanks } from "../services/leaderboardService";
import { SlashCommand } from "../types/command";
import { errorEmbed, successEmbed } from "../utils/embeds";

export const linkCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("link")
    .setDescription("Link your Discord account to a Duolingo profile")
    .addStringOption((option) =>
      option
        .setName("duolingo_username")
        .setDescription("Your Duolingo username")
        .setRequired(true)
    ),

  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    const duolingoUsername = interaction.options.getString("duolingo_username", true).trim();

    try {
      const bannedDiscordUser = await Banned.findOne({ discord_id: interaction.user.id }).lean();
      if (bannedDiscordUser) {
        await interaction.reply({
          flags: MessageFlags.Ephemeral,
          embeds: [errorEmbed("This Discord account is banned from linking.")]
        });
        return;
      }

      const duolingoUser = await getDuolingoUserByUsername(duolingoUsername);
      const bannedDuolingoUser = await Banned.findOne({ duolingo_id: duolingoUser.id }).lean();
      if (bannedDuolingoUser) {
        await interaction.reply({
          flags: MessageFlags.Ephemeral,
          embeds: [errorEmbed("This Duolingo account is banned from linking.")]
        });
        return;
      }

      const linkedToAnother = await Player.findOne({
        duolingo_id: duolingoUser.id,
        discord_id: { $ne: interaction.user.id }
      }).lean();

      if (linkedToAnother) {
        await interaction.reply({
          flags: MessageFlags.Ephemeral,
          embeds: [errorEmbed("That Duolingo account is already linked to another Discord user.")]
        });
        return;
      }

      const updated = await Player.findOneAndUpdate(
        { discord_id: interaction.user.id },
        {
          $set: {
            discord_id: interaction.user.id,
            discord_username: interaction.user.username,
            duolingo_id: duolingoUser.id,
            duolingo_username: duolingoUser.username,
            streak: duolingoUser.streak,
            "total-xp": duolingoUser["total-xp"],
            languages: duolingoUser.languages,
            discord_guild_id: null,
            discord_guild_name: null,
            discord_guild_owner: false
          }
        },
        { returnDocument: "after", upsert: true }
      );

      const ban = await Banned.findOne({
        $or: [{ discord_id: interaction.user.id }, { duolingo_id: duolingoUser.id }]
      }).lean();
      if (ban) {
        await Player.deleteOne({
          _id: updated._id,
          discord_id: interaction.user.id,
          duolingo_id: duolingoUser.id
        });
        await refreshGlobalLeaderboardRanks();
        await interaction.reply({
          flags: MessageFlags.Ephemeral,
          embeds: [errorEmbed("This account is banned from linking.")]
        });
        return;
      }

      await refreshGlobalLeaderboardRanks();

      await interaction.reply({
        flags: MessageFlags.Ephemeral,
        embeds: [
          successEmbed(
            "Link Complete",
            `Linked **${interaction.user.username}** to Duolingo account **${duolingoUser.username}**.`
          )
        ]
      });
    } catch (error) {
      console.error(error);
      await interaction.reply({
        flags: MessageFlags.Ephemeral,
        embeds: [errorEmbed("Could not link that Duolingo username. Please check the username and try again.")]
      });
    }
  }
};
