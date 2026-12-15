import { REST, Routes } from "discord.js";
import dotenv from "dotenv";
import { commands } from "./commands";

dotenv.config();

function requireEnv(name: string): string {
  const value = process.env[name];

  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }

  return value;
}

const discordToken = requireEnv("DISCORD_TOKEN");
const discordClientId = requireEnv("DISCORD_CLIENT_ID");
const discordGuildId = requireEnv("DISCORD_GUILD_ID");

async function deployGuildCommands(): Promise<void> {
  const rest = new REST({ version: "10" }).setToken(discordToken);
  const body = commands.map((command) => command.data.toJSON());

  await rest.put(Routes.applicationGuildCommands(discordClientId, discordGuildId), { body });
  console.log(`Registered ${body.length} slash commands in guild ${discordGuildId}.`);
}

deployGuildCommands().catch((error) => {
  console.error("Failed to deploy guild commands", error);
  process.exitCode = 1;
});
