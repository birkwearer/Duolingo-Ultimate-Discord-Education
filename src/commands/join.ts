import { ChatInputCommandInteraction, MessageFlags, SlashCommandBuilder } from "discord.js";
import { Player } from "../models/Player";
import { announcePlayerUpdate } from "../services/playerSyncService";
import { SlashCommand } from "../types/command";
import { ensureDudesRole } from "../utils/dudesRole";
import { errorEmbed, successEmbed } from "../utils/embeds";

export const joinCommand: SlashCommand = {
  data: new SlashCommandBuilder().setName("join").setDescription("Join this Discord guild leaderboard"),

  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    if (!interaction.inGuild() || !interaction.guild) {
      await interaction.reply({
        flags: MessageFlags.Ephemeral,
        embeds: [errorEmbed("This command can only be used inside a guild.")]
      });
      return;
    }

    const player = await Player.findOne({ discord_id: interaction.user.id });

    if (!player) {
      await interaction.reply({
        flags: MessageFlags.Ephemeral,
        embeds: [errorEmbed("You must use /link first before joining a guild.")]
      });
      return;
    }

    const dudesRole = await ensureDudesRole(interaction.guild);
    const member = await interaction.guild.members.fetch(interaction.user.id);
    if (!member.roles.cache.has(dudesRole.id)) {
      await member.roles.add(dudesRole);
    }

    if (player.discord_guild_id === interaction.guild.id) {
      await interaction.reply({
        flags: MessageFlags.Ephemeral,
        embeds: [successEmbed("Already Joined", `You are already part of **${interaction.guild.name}**.`)]
      });
      return;
    }

    player.discord_guild_id = interaction.guild.id;
    player.discord_guild_name = interaction.guild.name;
    player.guild_joined_timestamp = new Date();
    player.discord_guild_owner = interaction.guild.ownerId === interaction.user.id;
    await player.save();

    await interaction.reply({
      flags: MessageFlags.Ephemeral,
      embeds: [
        successEmbed("Joined Guild", `You are now part of **${interaction.guild.name}**.`)
      ]
    });

    try {
      await announcePlayerUpdate(interaction.client, player, [
        `streak: ${player.streak}`,
        `total-xp: ${player["total-xp"]}`
      ]);
    } catch (error) {
      console.error(`Failed to announce player join in guild ${interaction.guild.id}`, error);
      await interaction.followUp({
        flags: MessageFlags.Ephemeral,
        embeds: [errorEmbed("You joined, but the DUDE update could not be sent to the announcements channel.")]
      });
    }
  }
};
