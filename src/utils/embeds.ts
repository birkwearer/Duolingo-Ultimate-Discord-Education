import { ColorResolvable, EmbedBuilder } from "discord.js";

export const DUOLINGO_GREEN = "#58cc02" as ColorResolvable;

export function successEmbed(title: string, description: string): EmbedBuilder {
  return new EmbedBuilder().setColor(DUOLINGO_GREEN).setTitle(title).setDescription(description);
}

export function errorEmbed(description: string): EmbedBuilder {
  return new EmbedBuilder().setColor(DUOLINGO_GREEN).setTitle("Something went wrong").setDescription(description);
}
