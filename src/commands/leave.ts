import { ChatInputCommandInteraction, MessageFlags, SlashCommandBuilder } from "discord.js";
import { Player } from "../models/Player";
import { SlashCommand } from "../types/command";
import { errorEmbed, successEmbed } from "../utils/embeds";

export const leaveCommand: SlashCommand = {
  data: new SlashCommandBuilder().setName("leave").setDescription("Leave your current guild"),

  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    const player = await Player.findOne({ discord_id: interaction.user.id });

    if (!player) {
      await interaction.reply({
        flags: MessageFlags.Ephemeral,
        embeds: [errorEmbed("You do not have a linked profile. Use /link first.")]
      });
      return;
    }

    const previousGuildName = player.discord_guild_name ?? "your guild";

    player.discord_guild_id = null;
    player.discord_guild_name = null;
    player.discord_guild_owner = false;
    await player.save();

    await interaction.reply({
      flags: MessageFlags.Ephemeral,
      embeds: [successEmbed("Left Guild", `You left **${previousGuildName}**.`)]
    });
  }
};
