const test = require("node:test");
const assert = require("node:assert/strict");
const axios = require("axios");
const { Banned } = require("../src/models/Banned.ts");
const { Player } = require("../src/models/Player.ts");
const { freeDuolingoAccount } = require("../src/services/freeService.ts");
const { banPlayer } = require("../src/services/banService.ts");
const { linkCommand } = require("../src/commands/link.ts");

function setup(t, bans = [
  { _id: "ban-1", discord_id: "discord-1", duolingo_id: 12345, duolingo_username: "Duo.User" }
]) {
  const indexes = [
    { name: "duolingo_id_1", key: { duolingo_id: 1 }, unique: true }
  ];
  const events = [];
  function matches(record, condition) {
    if (condition.$or) return condition.$or.some((entry) => matches(record, entry));
    return Object.entries(condition).every(([key, value]) =>
      value instanceof RegExp ? typeof record[key] === "string" && value.test(record[key]) : record[key] === value
    );
  }
  t.mock.method(Banned, "find", (filter) => ({
    limit: () => ({ lean: async () => bans.filter((record) => matches(record, filter)).slice(0, 2) })
  }));
  t.mock.method(Banned, "findOne", (filter) => ({
    lean: async () => bans.find((record) => matches(record, filter)) ?? null
  }));
  t.mock.method(Banned, "findOneAndUpdate", async (filter, update) => {
    let record = bans.find((entry) => matches(entry, filter));
    if (update.$unset) {
      if (!record) return null;
      events.push("free");
      for (const key of Object.keys(update.$unset)) delete record[key];
    } else {
      if (!record) {
        record = { _id: `ban-${bans.length + 1}` };
        bans.push(record);
      }
      events.push("ban");
      Object.assign(record, update.$set);
    }
    return record;
  });
  t.mock.method(Banned.collection, "indexes", async () => [...indexes]);
  t.mock.method(Banned.collection, "createIndex", async (key, options) => {
    events.push("create-index");
    if (!indexes.some((index) => index.name === options.name)) indexes.push({ key, ...options });
    return options.name;
  });
  t.mock.method(Banned.collection, "dropIndex", async (name) => {
    events.push("drop-index");
    indexes.splice(indexes.findIndex((index) => index.name === name), 1);
  });
  t.mock.method(console, "log", () => {});
  return { bans, indexes, events };
}

test("free accepts a Discord ID or Duolingo username or ID and preserves the Discord ban", async (t) => {
  const { bans, indexes, events } = setup(t);
  for (const identifier of ["discord-1", "duo.user", "12345"]) {
    bans[0].duolingo_id = 12345;
    bans[0].duolingo_username = "Duo.User";
    events.length = 0;
    await freeDuolingoAccount(identifier);
    assert.deepEqual(bans[0], { _id: "ban-1", discord_id: "discord-1" });
    assert.deepEqual(
      events,
      identifier === "discord-1" ? ["create-index", "drop-index", "free"] : ["create-index", "free"]
    );
  }
  assert.equal(indexes.some((index) => index.name === "duolingo_id_1"), false);
  assert.equal(indexes.find((index) => index.name === "duolingo_id_sparse_unique").unique, true);
  assert.equal(indexes.find((index) => index.name === "duolingo_id_sparse_unique").sparse, true);
});

test("multiple Duolingo accounts can be freed while retaining their separate Discord bans", async (t) => {
  const { bans } = setup(t, [
    { _id: "1", discord_id: "one", duolingo_id: 1, duolingo_username: "first" },
    { _id: "2", discord_id: "two", duolingo_id: 2, duolingo_username: "second" }
  ]);
  await freeDuolingoAccount("one");
  await freeDuolingoAccount("two");
  assert.deepEqual(bans, [{ _id: "1", discord_id: "one" }, { _id: "2", discord_id: "two" }]);
});

test("free rejects missing, ambiguous, and already freed accounts without changing indexes", async (t) => {
  const { events } = setup(t, [
    { _id: "1", discord_id: "one", duolingo_id: 1, duolingo_username: "name" },
    { _id: "2", discord_id: "two", duolingo_id: 2, duolingo_username: "NAME" },
    { _id: "3", discord_id: "freed" }
  ]);
  await assert.rejects(freeDuolingoAccount(""), /Provide/);
  await assert.rejects(freeDuolingoAccount("missing"), /No banned account/);
  await assert.rejects(freeDuolingoAccount("name"), /Multiple bans/);
  await assert.rejects(freeDuolingoAccount("freed"), /does not have/);
  assert.deepEqual(events, []);
});

test("free does not change the ban if the replacement index cannot be created", async (t) => {
  const { bans, events } = setup(t);
  Banned.collection.createIndex.mock.mockImplementation(async () => { throw new Error("index failure"); });
  await assert.rejects(freeDuolingoAccount("discord-1"), /index failure/);
  assert.equal(bans[0].duolingo_id, 12345);
  assert.deepEqual(events, []);
});

test("freed Duolingo account can link and be banned again while the original Discord user remains banned", async (t) => {
  const { bans } = setup(t);
  const duo = { id: 12345, username: "Duo.User", streak: 1, "total-xp": 10, languages: [] };
  t.mock.method(axios, "get", async () => ({ data: { users: [duo] } }));
  t.mock.method(Player, "findOne", () => ({ lean: async () => null }));
  t.mock.method(Player, "findOneAndUpdate", async () => ({ _id: "player-2" }));
  t.mock.method(Player, "find", (filter) => filter.$or
    ? { limit: () => ({ lean: async () => [{
      _id: "player-2", discord_id: "discord-2", discord_username: "two",
      duolingo_id: duo.id, duolingo_username: duo.username
    }] }) }
    : { lean: async () => [] });
  t.mock.method(Player, "deleteOne", async () => ({ deletedCount: 1 }));

  await freeDuolingoAccount("discord-1");
  async function link(userId) {
    let response;
    await linkCommand.execute({
      user: { id: userId, username: userId },
      options: { getString: () => duo.username },
      reply: async (payload) => { response = payload; }
    });
    return response;
  }
  assert.match((await link("discord-1")).embeds[0].toJSON().description, /banned/);
  assert.equal((await link("discord-2")).embeds[0].toJSON().title, "Link Complete");
  await banPlayer("discord-2");
  assert.equal(bans.length, 2);
  assert.equal(bans[0].discord_id, "discord-1");
  assert.equal(bans[1].discord_id, "discord-2");
  assert.equal(bans[1].duolingo_id, duo.id);
  assert.match((await link("discord-3")).embeds[0].toJSON().description, /banned/);
});
