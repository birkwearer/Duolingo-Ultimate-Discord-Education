const test = require("node:test");
const assert = require("node:assert/strict");
const { Banned } = require("../src/models/Banned.ts");
const { Player } = require("../src/models/Player.ts");
const { banPlayer } = require("../src/services/banService.ts");

const player = {
  _id: "player-id",
  discord_id: "123456789012345678",
  discord_username: "Discord.User",
  duolingo_id: 12345,
  duolingo_username: "Duo.User"
};

function setup(t, players = [player]) {
  const events = [];
  t.mock.method(Player, "find", (filter) => {
    if (!filter.$or) return { lean: async () => [] };
    const matches = players.filter((entry) => filter.$or.some((condition) => {
      const [key, value] = Object.entries(condition)[0];
      return value instanceof RegExp ? value.test(entry[key]) : entry[key] === value;
    }));
    return { limit: () => ({ lean: async () => matches.slice(0, 2) }) };
  });
  t.mock.method(Banned, "findOneAndUpdate", async (filter, update) => {
    events.push({ type: "ban", filter, data: update.$set });
  });
  t.mock.method(Player, "deleteOne", async (filter) => {
    events.push({ type: "delete", filter });
    return { deletedCount: 1 };
  });
  t.mock.method(console, "log", () => {});
  return events;
}

test("ban matches Discord and Duolingo usernames or IDs and saves identities before deletion", async (t) => {
  const events = setup(t);
  for (const identifier of ["discord.user", "DUO.USER", player.discord_id, "12345"]) {
    events.length = 0;
    await banPlayer(identifier);
    assert.deepEqual(events.map((event) => event.type), ["ban", "delete"]);
    assert.deepEqual(events[0].data, {
      discord_id: player.discord_id,
      duolingo_id: player.duolingo_id,
      duolingo_username: player.duolingo_username
    });
    assert.deepEqual(events[1].filter, {
      _id: player._id,
      discord_id: player.discord_id,
      duolingo_id: player.duolingo_id
    });
  }
});

test("ban rejects missing, ambiguous, and regex-like nonmatching identifiers", async (t) => {
  const events = setup(t, [player, { ...player, _id: "other", discord_username: "Duo.User" }]);
  await assert.rejects(banPlayer(""), /Provide/);
  await assert.rejects(banPlayer("Duo.User"), /Multiple players/);
  await assert.rejects(banPlayer("Duo.User.*"), /No linked player/);
  assert.deepEqual(events, []);
});

test("ban does not delete a player if saving the ban fails", async (t) => {
  const events = setup(t);
  Banned.findOneAndUpdate.mock.mockImplementation(async () => { throw new Error("database failure"); });
  await assert.rejects(banPlayer(player.discord_id), /database failure/);
  assert.deepEqual(events, []);
});

test("ban succeeds when a concurrent link check already removed the player", async (t) => {
  setup(t);
  Player.deleteOne.mock.mockImplementation(async () => ({ deletedCount: 0 }));
  t.mock.method(Player, "exists", async () => null);
  await banPlayer(player.discord_id);
});

test("ban reports a player that changed before deletion", async (t) => {
  setup(t);
  Player.deleteOne.mock.mockImplementation(async () => ({ deletedCount: 0 }));
  t.mock.method(Player, "exists", async () => ({ _id: player._id }));
  await assert.rejects(banPlayer(player.discord_id), /ban was saved.*player changed/);
});
