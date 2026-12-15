import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonInteraction,
  ButtonStyle,
  ChatInputCommandInteraction,
  MessageFlags,
  SlashCommandBuilder
} from "discord.js";
import { mongo } from "mongoose";
import { NudgeCooldown } from "../models/NudgeCooldown";
import { ButtonHandler, SlashCommand } from "../types/command";
import { ensureDudesRole } from "../utils/dudesRole";
import { errorEmbed } from "../utils/embeds";

const PREFIX = "nudge:";
const COOLDOWN_MS = 24 * 60 * 60 * 1000;
const COOLDOWN_MESSAGE = "You can send another nudge 24 hours after your last one.";
const NUDGE_BUTTONS = [
  ["strength", "💪", "HERCULES! HERCULES!"],
  ["gold", "🥇", "DREAM TEAM! MONEY TEAM!"],
  ["teamwork", "🤝", "I know we can do it! I believe in us!"],
  ["star", "⭐", "Duolingo for an hour, Duolingo for a week!"]
] as const;

function nudgeButtons(disabled: boolean): ActionRowBuilder<ButtonBuilder> {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    ...NUDGE_BUTTONS.map(([id, emoji]) =>
      new ButtonBuilder()
        .setCustomId(`${PREFIX}${id}`)
        .setEmoji(emoji)
        .setStyle(ButtonStyle.Secondary)
        .setDisabled(disabled)
    )
  );
}

export const nudgeCommand: SlashCommand & ButtonHandler = {
  customIdPrefix: PREFIX,

  data: new SlashCommandBuilder()
    .setName("nudge")
    .setDescription("Encourage members to increase their XP or streak"),

  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    const cooldown = await NudgeCooldown.findOne({
      _id: interaction.user.id,
      sent_at: { $gt: new Date(Date.now() - COOLDOWN_MS) }
    }).lean();
    if (cooldown) {
      await interaction.reply({ flags: MessageFlags.Ephemeral, embeds: [errorEmbed(COOLDOWN_MESSAGE)] });
      return;
    }

    await interaction.reply({
      content: "",
      flags: MessageFlags.Ephemeral,
      components: [nudgeButtons(false)]
    });
  },

  async handleButton(interaction: ButtonInteraction): Promise<void> {
    const button = NUDGE_BUTTONS.find(([id]) => interaction.customId === `${PREFIX}${id}`);
    if (!button) {
      await interaction.reply({ flags: MessageFlags.Ephemeral, embeds: [errorEmbed("Invalid nudge action.")] });
      return;
    }

    if (!interaction.inGuild() || !interaction.guild || !interaction.channel || !("send" in interaction.channel)) {
      await interaction.reply({
        flags: MessageFlags.Ephemeral,
        embeds: [errorEmbed("Nudges can only be sent in a server channel.")]
      });
      return;
    }

    await interaction.deferUpdate();
    const userId = interaction.user.id;
    const claimId = interaction.id;
    const now = new Date();

    try {
      await NudgeCooldown.updateOne(
        { _id: userId, sent_at: { $lte: new Date(now.getTime() - COOLDOWN_MS) } },
        { $set: { sent_at: now, claim_id: claimId } },
        { upsert: true }
      );
    } catch (error) {
      if (!(error instanceof mongo.MongoServerError) || error.code !== 11000) {
        throw error;
      }

      await interaction.followUp({
        flags: MessageFlags.Ephemeral,
        embeds: [errorEmbed(COOLDOWN_MESSAGE)]
      });
      return;
    }

    let buttonsDisabled = false;
    try {
      await interaction.editReply({ components: [nudgeButtons(true)] });
      buttonsDisabled = true;
      const role = await ensureDudesRole(interaction.guild);
      await interaction.channel.send({
        content: `<@&${role.id}> ${button[2]}`,
        allowedMentions: { roles: [role.id] }
      });
    } catch (error) {
      try {
        await NudgeCooldown.deleteOne({ _id: userId, claim_id: claimId });
      } catch (cleanupError) {
        console.error(`Failed to release nudge cooldown for ${userId}`, cleanupError);
      }
      if (buttonsDisabled) {
        try {
          await interaction.editReply({ components: [nudgeButtons(false)] });
        } catch (restoreError) {
          console.error(`Failed to restore nudge buttons for ${userId}`, restoreError);
        }
      }
      throw error;
    }

    await NudgeCooldown.updateOne(
      { _id: userId, claim_id: claimId },
      { $set: { sent_at: new Date() } }
    );
    await interaction.editReply({ content: "Nudged!" });
  }
};