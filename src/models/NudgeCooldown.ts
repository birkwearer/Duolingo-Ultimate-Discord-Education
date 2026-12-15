import { Schema, model } from "mongoose";

const nudgeCooldownSchema = new Schema({
  _id: { type: String, required: true },
  sent_at: { type: Date, required: true },
  claim_id: { type: String, required: true }
});

export const NudgeCooldown = model("DUDENudgeCooldown", nudgeCooldownSchema);
