import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonInteraction,
  ButtonStyle,
  ChatInputCommandInteraction,
  MessageFlags,
  SlashCommandBuilder
} from "discord.js";
import { Player } from "../models/Player";
import { getGuildStandings, getPlayerStandings } from "../services/leaderboardService";
import { ButtonHandler, SlashCommand } from "../types/command";
import { errorEmbed, successEmbed } from "../utils/embeds";

const PAGE_SIZE = 10;
const PREFIX = "leaderboard";

type BoardType = "player" | "guild-player" | "guild";

async function buildPage(
  type: BoardType,
  requestedPage: number | "jump",
  interaction: ChatInputCommandInteraction | ButtonInteraction
) {
  const guild = interaction.guild;
  if (type === "guild-player" && !guild) {
    throw new Error("A guild is required for the guild player leaderboard.");
  }

  let lines: string[];
  let rankIndex: number;
  if (type === "player" || type === "guild-player") {
    const standings = await getPlayerStandings(type === "guild-player" ? guild?.id : undefined);
    rankIndex = standings.findIndex((player) => player.discordId === interaction.user.id);
    lines = standings.map(
      (p) =>
        `${type === "player" ? `[${p.guildName ?? ""}] ` : ""}[${p.username}](https://www.duolingo.com/profile/${encodeURIComponent(p.username)}) 🔥${p.streak} days ⚡️${p.totalXp.toLocaleString()} XP`
    );
  } else {
    const [standings, player] = await Promise.all([
      getGuildStandings(),
      Player.findOne({ discord_id: interaction.user.id }).select("discord_guild_id").lean()
    ]);
    rankIndex = player?.discord_guild_id
      ? standings.findIndex((standing) => standing.id === player.discord_guild_id)
      : -1;
    lines = standings.map((g) => `${g.name} 🔥${g.totalStreak.toLocaleString()} days ⚡️${g.totalXp.toLocaleString()} XP`);
  }

  if (requestedPage === "jump" && rankIndex === -1) {
    return null;
  }

  const totalPages = Math.max(1, Math.ceil(lines.length / PAGE_SIZE));
  const targetPage = requestedPage === "jump" ? Math.floor(rankIndex / PAGE_SIZE) : requestedPage;
  const page = Math.min(Math.max(targetPage, 0), totalPages - 1);
  const start = page * PAGE_SIZE;

  const description =
    lines.length === 0
      ? "Nothing to show yet."
      : lines
          .slice(start, start + PAGE_SIZE)
          .map((line, index) => `**${start + index + 1}.** ${line}`)
          .join("\n");

  const embed = successEmbed(
    type === "player" ? "Player Leaderboard" : type === "guild-player" ? `${guild?.name} Leaderboard` : "Global Guild Leaderboard",
    description
  ).setFooter({ text: `Page ${page + 1} of ${totalPages}` });

  const thumbnailUrl = type === "guild-player"
    ? guild?.iconURL()
    : interaction.client.user.displayAvatarURL();
  if (thumbnailUrl) {
    embed.setThumbnail(thumbnailUrl);
  }

  const id = (target: number | "jump") => `${PREFIX}:${type}:${target}:${interaction.user.id}`;
  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(id(page - 1))
      .setLabel("Previous")
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(page === 0),
    new ButtonBuilder()
      .setCustomId(id(page + 1))
      .setLabel("Next")
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(page >= totalPages - 1)
  );

  if (rankIndex !== -1) {
    row.addComponents(
      new ButtonBuilder()
        .setCustomId(id("jump"))
        .setLabel("Jump to rank")
        .setStyle(ButtonStyle.Secondary)
        .setDisabled(Math.floor(rankIndex / PAGE_SIZE) === page)
    );
  }

  return { embeds: [embed], components: [row] };
}

export const leaderboardCommand: SlashCommand & ButtonHandler = {
  customIdPrefix: `${PREFIX}:`,

  data: new SlashCommandBuilder()
    .setName("leaderboard")
    .setDescription("View the Duolingo leaderboards")
    .addSubcommand((sub) => sub.setName("player").setDescription("Global player leaderboard"))
    .addSubcommand((sub) => sub.setName("guild").setDescription("Player leaderboard for this guild"))
    .addSubcommand((sub) => sub.setName("global-guild").setDescription("Global guild leaderboard")),

  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    const subcommand = interaction.options.getSubcommand();
    if (subcommand !== "player" && subcommand !== "guild" && subcommand !== "global-guild") {
      await interaction.reply({ flags: MessageFlags.Ephemeral, embeds: [errorEmbed("Invalid leaderboard option.")] });
      return;
    }

    const type: BoardType = subcommand === "guild" ? "guild-player" : subcommand === "global-guild" ? "guild" : "player";
    if (type === "guild-player" && !interaction.guild) {
      await interaction.reply({
        flags: MessageFlags.Ephemeral,
        embeds: [errorEmbed("The guild leaderboard requires an available guild.")]
      });
      return;
    }

    const page = await buildPage(type, 0, interaction);
    if (!page) {
      throw new Error("Unable to build leaderboard page.");
    }
    await interaction.reply(page);
  },

  async handleButton(interaction: ButtonInteraction): Promise<void> {
    const [, type, page, invokerId] = interaction.customId.split(":");

    if (type !== "player" && type !== "guild-player" && type !== "guild") {
      await interaction.reply({ flags: MessageFlags.Ephemeral, embeds: [errorEmbed("Invalid leaderboard action.")] });
      return;
    }

    if (interaction.user.id !== invokerId) {
      await interaction.reply({
        flags: MessageFlags.Ephemeral,
        embeds: [errorEmbed("Only the user who ran this command can change pages. Run /leaderboard yourself.")]
      });
      return;
    }

    if (type === "guild-player" && !interaction.guild) {
      await interaction.reply({
        flags: MessageFlags.Ephemeral,
        embeds: [errorEmbed("The guild leaderboard requires an available guild.")]
      });
      return;
    }

    if (page !== "jump" && !/^\d+$/.test(page)) {
      await interaction.reply({ flags: MessageFlags.Ephemeral, embeds: [errorEmbed("Invalid leaderboard action.")] });
      return;
    }

    const result = await buildPage(type, page === "jump" ? "jump" : Number(page), interaction);
    if (!result) {
      await interaction.reply({
        flags: MessageFlags.Ephemeral,
        embeds: [errorEmbed("Your rank is no longer available on this leaderboard.")]
      });
      return;
    }
    await interaction.update(result);
  }
};
