import { Client, Events, GatewayIntentBits, InteractionReplyOptions, MessageFlags } from "discord.js";
import dotenv from "dotenv";
import mongoose from "mongoose";
import { buttonHandlers, slashCommandMap, userContextCommandMap } from "./commands";
import { syncAllPlayers } from "./services/playerSyncService";
import { ensureDudesRole } from "./utils/dudesRole";
import { errorEmbed } from "./utils/embeds";

dotenv.config();

function requireEnv(name: string): string {
  const value = process.env[name];

  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }

  return value;
}

const mongoUri = requireEnv("MONGODB_URI");
const discordToken = requireEnv("DISCORD_TOKEN");
const duolingoSyncIntervalMinutes = Number(process.env.DUOLINGO_SYNC_INTERVAL_MINUTES ?? 10);

async function bootstrap(): Promise<void> {
  await mongoose.connect(mongoUri);
  console.log("Connected to MongoDB");

  const client = new Client({
    intents: [GatewayIntentBits.Guilds]
  });

  client.on(Events.GuildCreate, async (guild) => {
    try {
      await ensureDudesRole(guild);
    } catch (error) {
      console.error(`Failed to create DUDES role in guild ${guild.id}`, error);
    }
  });

  client.once(Events.ClientReady, async (readyClient) => {
    console.log(`Logged in as ${readyClient.user.tag}`);

    await syncAllPlayers(client);

    const intervalMs = Math.max(duolingoSyncIntervalMinutes, 1) * 60 * 1000;
    setInterval(() => {
      syncAllPlayers(client).catch((error) => {
        console.error("Scheduled sync failed", error);
      });
    }, intervalMs);
  });

  client.on(Events.InteractionCreate, async (interaction) => {
    try {
      if (interaction.isChatInputCommand()) {
        const command = slashCommandMap.get(interaction.commandName);
        if (!command) {
          return;
        }

        await command.execute(interaction);
        return;
      }

      if (interaction.isUserContextMenuCommand()) {
        const command = userContextCommandMap.get(interaction.commandName);
        if (!command) {
          return;
        }

        await command.execute(interaction);
        return;
      }

      if (interaction.isButton()) {
        const handler = buttonHandlers.find((candidate) =>
          interaction.customId.startsWith(candidate.customIdPrefix)
        );

        if (!handler) {
          return;
        }

        await handler.handleButton(interaction);
      }
    } catch (error) {
      const commandName = interaction.isCommand() ? interaction.commandName : "interaction";
      console.error(`Command failed: ${commandName}`, error);

      const payload: InteractionReplyOptions = {
        embeds: [errorEmbed("An unexpected error occurred while running this command.")],
        flags: MessageFlags.Ephemeral
      };

      if (!interaction.isRepliable()) {
        return;
      }

      if (interaction.replied || interaction.deferred) {
        await interaction.followUp(payload);
      } else {
        await interaction.reply(payload);
      }
    }
  });

  await client.login(discordToken);
}

bootstrap().catch((error) => {
  console.error("Failed to start bot", error);
  process.exitCode = 1;
});
