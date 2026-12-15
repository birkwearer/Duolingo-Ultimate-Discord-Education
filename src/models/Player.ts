import { InferSchemaType, Schema, model } from "mongoose";

const languageSchema = new Schema(
  {
    language: { type: String, default: "" },
    language_string: { type: String, default: "" },
    points: { type: Number, default: 0 }
  },
  { _id: false }
);

const playerSchema = new Schema(
  {
    discord_id: { type: String, required: true },
    discord_username: { type: String, required: true },
    duolingo_id: { type: Number, required: true, unique: true },
    duolingo_username: { type: String, required: true, unique: true },
    discord_guild_id: { type: String, default: null, index: true },
    discord_guild_name: { type: String, default: null },
    guild_joined_timestamp: { type: Date, default: null },
    discord_guild_owner: { type: Boolean, default: false },
    discord_global_leaderboard_rank: { type: Number, default: null },
    streak: { type: Number, default: 0 },
    assigned_xp: { type: Number, default: null },
    "total-xp": { type: Number, default: 0 },
    languages: { type: [languageSchema], default: [] }
  },
  { timestamps: true }
);

playerSchema.index({ discord_id: 1 }, { unique: true });

export type PlayerDocument = InferSchemaType<typeof playerSchema>;

export const Player = model("DUDEPlayer", playerSchema);
