import { InferSchemaType, Schema, model } from "mongoose";

const guildSettingsSchema = new Schema(
  {
    guild_id: { type: String, required: true, unique: true },
    guild_name: { type: String, required: true },
    announcements_channel_id: { type: String, default: null }
  },
  { timestamps: true }
);

export type GuildSettingsDocument = InferSchemaType<typeof guildSettingsSchema>;

export const GuildSettings = model("DUDEGuildSettings", guildSettingsSchema);
