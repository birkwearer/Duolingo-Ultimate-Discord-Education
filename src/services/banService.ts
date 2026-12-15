import { Banned } from "../models/Banned";
import { Player } from "../models/Player";
import { exactUsernameRegex } from "../utils/username";
import { refreshGlobalLeaderboardRanks } from "./leaderboardService";

export async function banPlayer(identifier: string): Promise<void> {
  const value = identifier.trim();
  if (!value) {
    throw new Error("Provide a Discord or Duolingo username or ID.");
  }

  const username = exactUsernameRegex(value);
  const alternatives: Array<Record<string, string | number | RegExp>> = [
    { discord_username: username },
    { duolingo_username: username },
    { discord_id: value }
  ];
  if (/^\d+$/.test(value) && Number.isSafeInteger(Number(value))) {
    alternatives.push({ duolingo_id: Number(value) });
  }

  const players = await Player.find({ $or: alternatives }).limit(2).lean();
  if (players.length === 0) {
    throw new Error("No linked player matches that username or ID.");
  }
  if (players.length > 1) {
    throw new Error("Multiple players match that identifier. Use a unique ID instead.");
  }

  const player = players[0];
  await Banned.findOneAndUpdate(
    { discord_id: player.discord_id, duolingo_id: player.duolingo_id },
    {
      $set: {
        discord_id: player.discord_id,
        duolingo_id: player.duolingo_id,
        duolingo_username: player.duolingo_username
      }
    },
    { upsert: true, returnDocument: "after", runValidators: true }
  );

  const result = await Player.deleteOne({
    _id: player._id,
    discord_id: player.discord_id,
    duolingo_id: player.duolingo_id
  });
  if (result.deletedCount !== 1 && await Player.exists({ _id: player._id })) {
    throw new Error("The ban was saved, but the player changed or could not be deleted. Check the player record.");
  }

  await refreshGlobalLeaderboardRanks();
  console.log(`Banned Discord user ${player.discord_id} and Duolingo user ${player.duolingo_username}.`);
}
