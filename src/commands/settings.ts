import {
  ChannelType,
  ChatInputCommandInteraction,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder
} from "discord.js";
import { GuildSettings } from "../models/GuildSettings";
import { SlashCommand } from "../types/command";
import { errorEmbed, successEmbed } from "../utils/embeds";

export const settingsCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("settings")
    .setDescription("Configure guild-specific Duolingo update settings")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand((sub) =>
      sub
        .setName("view")
        .setDescription("View current guild settings")
    )
    .addSubcommand((sub) =>
      sub
        .setName("channel")
        .setDescription("Set the updates/announcement channel")
        .addChannelOption((option) =>
          option
            .setName("target")
            .setDescription("The channel that receives updates")
            .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
            .setRequired(true)
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName("clear")
        .setDescription("Clear updates/announcement channel")
    ),

  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    if (!interaction.inGuild() || !interaction.guild) {
      await interaction.reply({
        flags: MessageFlags.Ephemeral,
        embeds: [errorEmbed("This command can only be used inside a guild.")]
      });
      return;
    }

    if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
      await interaction.reply({
        flags: MessageFlags.Ephemeral,
        embeds: [errorEmbed("You need Manage Guild permission to use /settings.")]
      });
      return;
    }

    const subcommand = interaction.options.getSubcommand();

    if (subcommand === "view") {
      const current = await GuildSettings.findOne({ guild_id: interaction.guild.id }).lean();
      const channelText = current?.announcements_channel_id
        ? `<#${current.announcements_channel_id}>`
        : "Not configured";

      await interaction.reply({
        flags: MessageFlags.Ephemeral,
        embeds: [
          successEmbed(
            "Guild Settings",
            `Guild: **${interaction.guild.name}**\nUpdates Channel: ${channelText}`
          )
        ]
      });
      return;
    }

    if (subcommand === "channel") {
      const channel = interaction.options.getChannel("target", true);

      await GuildSettings.findOneAndUpdate(
        { guild_id: interaction.guild.id },
        {
          $set: {
            guild_id: interaction.guild.id,
            guild_name: interaction.guild.name,
            announcements_channel_id: channel.id
          }
        },
        { upsert: true, returnDocument: "after" }
      );

      await interaction.reply({
        flags: MessageFlags.Ephemeral,
        embeds: [
          successEmbed(
            "Settings Updated",
            `Duolingo player updates will now be posted in <#${channel.id}>.`
          )
        ]
      });
      return;
    }

    await GuildSettings.findOneAndUpdate(
      { guild_id: interaction.guild.id },
      {
        $set: {
          guild_id: interaction.guild.id,
          guild_name: interaction.guild.name,
          announcements_channel_id: null
        }
      },
      { upsert: true, returnDocument: "after" }
    );

    await interaction.reply({
        flags: MessageFlags.Ephemeral,
        embeds: [successEmbed("Settings Updated", "Announcements channel has been cleared.")]
    });
  }
};
