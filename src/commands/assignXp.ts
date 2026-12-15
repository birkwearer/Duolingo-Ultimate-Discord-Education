import {
  ChatInputCommandInteraction,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder
} from "discord.js";
import { GuildSettings } from "../models/GuildSettings";
import { Player } from "../models/Player";
import { SlashCommand } from "../types/command";
import { ensureDudesRole } from "../utils/dudesRole";
import { errorEmbed, successEmbed } from "../utils/embeds";

const XP_OPTIONS = [10, 50, 75, 150] as const;

export const assignXpCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("assign-xp")
    .setDescription("Assign the same XP task to every linked player in this guild")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .setDMPermission(false)
    .addIntegerOption((option) =>
      option
        .setName("xp")
        .setDescription("Amount of XP each player must earn")
        .setRequired(true)
        .addChoices(...XP_OPTIONS.map((xp) => ({ name: `${xp} XP`, value: xp })))
    ),

  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    if (!interaction.inGuild() || !interaction.guildId || !interaction.guild) {
      await interaction.reply({
        flags: MessageFlags.Ephemeral,
        embeds: [errorEmbed("This command can only be used inside a guild.")]
      });
      return;
    }

    if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
      await interaction.reply({
        flags: MessageFlags.Ephemeral,
        embeds: [errorEmbed("You need Manage Guild permission to use Assign XP.")]
      });
      return;
    }

    const settings = await GuildSettings.findOne({ guild_id: interaction.guildId }).lean();
    if (!settings?.announcements_channel_id) {
      await interaction.reply({
        flags: MessageFlags.Ephemeral,
        embeds: [errorEmbed("No announcements channel is configured. Use /settings channel first.")]
      });
      return;
    }

    const channel = await interaction.client.channels
      .fetch(settings.announcements_channel_id)
      .catch(() => null);
    if (!channel?.isTextBased() || !("send" in channel)) {
      await interaction.reply({
        flags: MessageFlags.Ephemeral,
        embeds: [errorEmbed("Configured announcements channel is not available.")]
      });
      return;
    }

    const xp = interaction.options.getInteger("xp", true);
    const players = await Player.find({ discord_guild_id: interaction.guildId });

    if (players.length === 0) {
      await interaction.reply({
        flags: MessageFlags.Ephemeral,
        embeds: [errorEmbed("No linked players have joined this guild yet.")]
      });
      return;
    }

    const dudesRole = await ensureDudesRole(interaction.guild);
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    await Player.bulkWrite(
      players.map((player) => ({
        updateOne: {
          filter: { _id: player._id },
          update: { $set: { assigned_xp: Number(player["total-xp"] ?? 0) + xp } }
        }
      }))
    );

    await channel.send({
      content: `<@&${dudesRole.id}>`,
      allowedMentions: { roles: [dudesRole.id] },
      embeds: [
        successEmbed(
          "XP Assigned",
          [
            `Everyone in **${interaction.guild.name}** was assigned **${xp} XP** by <@${interaction.user.id}>.`,
            `Task target: earn **${xp} more XP** than your current total.`
          ].join("\n")
        )
      ]
    });

    await interaction.editReply({
      embeds: [
        successEmbed("XP Assigned", `Assigned **${xp} XP** to **${players.length}** player(s).`)
      ]
    });
  }
};
