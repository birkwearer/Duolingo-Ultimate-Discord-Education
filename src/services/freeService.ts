import { Banned } from "../models/Banned";
import { exactUsernameRegex } from "../utils/username";

async function ensureFreeableIndex(): Promise<void> {
  const indexes = await Banned.collection.indexes();
  const blockingIndexes = indexes.filter((index) =>
    index.unique &&
    index.key.duolingo_id === 1 &&
    Object.keys(index.key).length === 1 &&
    !index.sparse &&
    !index.partialFilterExpression
  );
  if (blockingIndexes.some((index) => index.name !== "duolingo_id_1")) {
    throw new Error("An unexpected unique Duolingo ID index prevents freeing accounts; check the database indexes.");
  }

  await Banned.collection.createIndex(
    { duolingo_id: 1 },
    { name: "duolingo_id_sparse_unique", unique: true, sparse: true }
  );
  if (blockingIndexes.length > 0) {
    await Banned.collection.dropIndex("duolingo_id_1");
  }
}

export async function freeDuolingoAccount(identifier: string): Promise<void> {
  const value = identifier.trim();
  if (!value) {
    throw new Error("Provide a banned Discord ID or Duolingo username or ID.");
  }

  const username = exactUsernameRegex(value);
  const alternatives: Array<Record<string, string | number | RegExp>> = [
    { discord_id: value },
    { duolingo_username: username }
  ];
  if (/^\d+$/.test(value) && Number.isSafeInteger(Number(value))) {
    alternatives.push({ duolingo_id: Number(value) });
  }

  const bans = await Banned.find({ $or: alternatives }).limit(2).lean();
  if (bans.length === 0) {
    throw new Error("No banned account matches that identifier.");
  }
  if (bans.length > 1) {
    throw new Error("Multiple bans match that identifier. Use a unique ID instead.");
  }

  const ban = bans[0];
  if (ban.duolingo_id == null || !ban.duolingo_username) {
    throw new Error("This Discord ban does not have a Duolingo account to free.");
  }

  await ensureFreeableIndex();
  const updated = await Banned.findOneAndUpdate(
    { _id: ban._id, discord_id: ban.discord_id, duolingo_id: ban.duolingo_id },
    { $unset: { duolingo_id: 1, duolingo_username: 1 } },
    { returnDocument: "after", runValidators: true }
  );
  if (!updated) {
    throw new Error("The ban changed before the Duolingo account could be freed. Try again.");
  }

  console.log(`Freed Duolingo user ${ban.duolingo_username}; Discord user ${ban.discord_id} remains banned.`);
}
