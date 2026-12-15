import { InferSchemaType, Schema, model } from "mongoose";

const bannedSchema = new Schema(
  {
    discord_id: { type: String, required: true, unique: true },
    duolingo_id: { type: Number },
    duolingo_username: { type: String }
  },
  { timestamps: true }
);

bannedSchema.index(
  { duolingo_id: 1 },
  { name: "duolingo_id_sparse_unique", unique: true, sparse: true }
);

export type BannedDocument = InferSchemaType<typeof bannedSchema>;
export const Banned = model("DUDEBanned", bannedSchema);
