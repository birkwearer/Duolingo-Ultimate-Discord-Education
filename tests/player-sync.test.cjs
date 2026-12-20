const test = require("node:test");
const assert = require("node:assert/strict");
const axios = require("axios");
const { GuildSettings } = require("../src/models/GuildSettings.ts");
const { Player } = require("../src/models/Player.ts");
const { syncAllPlayers } = require("../src/services/playerSyncService.ts");

function player(id, guildId, options = {}) {
  return {
    _id: id,
    discord_id: `discord-${id}`,
    discord_username: options.discordUsername ?? `member-${id}`,
    discord_guild_id: guildId,
    discord_guild_name: guildId,
    duolingo_id: Number(id),
    duolingo_username: `learner-${id}`,
    streak: 1,
    "total-xp": 100,
    assigned_xp: options.assignedXp ?? null,
    languages: [],
    currentXp: options.currentXp ?? 110,
    currentStreak: options.currentStreak ?? 1
  };
}

function setup(t, players) {
  const messages = new Map();
  const updates = [];
  t.mock.method(Player, "find", () => ({ lean: async () => players }));
  t.mock.method(Player, "updateOne", async (filter, update) => { updates.push({ filter, update }); });
  t.mock.method(GuildSettings, "findOne", ({ guild_id }) => ({
    lean: async () => ({ announcements_channel_id: `channel-${guild_id}` })
  }));
  t.mock.method(axios, "get", async (_url, { params }) => {
    const entry = players.find((candidate) => candidate.duolingo_username === params.username);
    return {
      data: {
        users: [{
          id: entry.duolingo_id,
          username: entry.duolingo_username,
          streak: entry.currentStreak,
          "total-xp": entry.currentXp,
          languages: []
        }]
      }
    };
  });
  const client = {
    channels: {
      fetch: async (id) => ({
        isTextBased: () => true,
        send: async (payload) => {
          const entries = messages.get(id) ?? [];
          entries.push(payload);
          messages.set(id, entries);
        }
      })
    }
  };
  return { client, messages, updates };
}

test("sync groups player changes and completed XP tasks by guild without pings", async (t) => {
  const players = [
    player("1", "guild-a", { assignedXp: 105 }),
    player("2", "guild-a"),
    player("3", "guild-b"),
    player("4", "guild-a", { currentXp: 100 })
  ];
  const { client, messages, updates } = setup(t, players);
  await syncAllPlayers(client);

  const guildA = messages.get("channel-guild-a");
  assert.equal(guildA.length, 1);
  assert.equal(guildA[0].content, undefined);
  assert.deepEqual(guildA[0].allowedMentions, { parse: [] });
  const embeds = guildA[0].embeds.map((embed) => embed.toJSON());
  assert.deepEqual(embeds.map((embed) => embed.title), [
    "DUDE Update", "Assigned XP Task Completed", "DUDE Update"
  ]);
  assert.equal(embeds[0].description, "<@discord-1> ⚡️(+10)");
  assert.match(embeds[1].description, /member-1/);
  assert.equal(embeds[2].description, "<@discord-2> ⚡️(+10)");
  assert.ok(embeds.every((embed) => !embed.description.includes("discord-4")));
  assert.equal(messages.get("channel-guild-b").length, 1);
  assert.equal(messages.get("channel-guild-b")[0].content, undefined);
  assert.deepEqual(messages.get("channel-guild-b")[0].allowedMentions, { parse: [] });
  assert.ok(updates.some((entry) => entry.filter._id === "1" && entry.update.$set.assigned_xp === null));
});

test("sync shows streak increases only alongside XP increases", async (t) => {
  const players = [
    player("1", "guild-a", { currentXp: 175, currentStreak: 2 }),
    player("2", "guild-a", { currentXp: 110, currentStreak: 0 }),
    player("3", "guild-a", { currentXp: 90, currentStreak: 2 }),
    player("4", "guild-a", { currentXp: 100, currentStreak: 2 })
  ];
  const { client, messages } = setup(t, players);
  await syncAllPlayers(client);

  const embeds = messages.get("channel-guild-a")[0].embeds.map((embed) => embed.toJSON());
  assert.deepEqual(embeds.map((embed) => embed.description), [
    "<@discord-1> 🔥(+1) ⚡️(+75)",
    "<@discord-2> ⚡️(+10)",
    "<@discord-3> ⚡️(-10)"
  ]);
});

test("large syncs split messages without pinging anyone", async (t) => {
  const players = Array.from({ length: 12 }, (_, i) => player(String(i + 1), "guild-a"));
  const { client, messages } = setup(t, players);
  await syncAllPlayers(client);

  const sent = messages.get("channel-guild-a");
  assert.deepEqual(sent.map((message) => message.embeds.length), [10, 2]);
  assert.ok(sent.every((message) => message.content === undefined));
  assert.ok(sent.every((message) => message.allowedMentions.parse.length === 0));
});

test("sync respects Discord's combined embed size without pinging anyone", async (t) => {
  const players = Array.from({ length: 8 }, (_, i) =>
    player(String(i + 1), "guild-a", { discordUsername: "x".repeat(900), assignedXp: 105 })
  );
  const { client, messages } = setup(t, players);
  await syncAllPlayers(client);

  const sent = messages.get("channel-guild-a");
  assert.ok(sent.length > 1);
  assert.equal(sent.flatMap((message) => message.embeds).length, players.length * 2);
  assert.ok(sent.every((message) => message.embeds.reduce((sum, embed) => sum + embed.length, 0) <= 6000));
  assert.ok(sent.every((message) => message.content === undefined));
  assert.ok(sent.every((message) => message.allowedMentions.parse.length === 0));
});

test("a failed batch is logged without blocking later batches or other guilds", async (t) => {
  const players = Array.from({ length: 11 }, (_, i) => player(String(i + 1), "guild-a"));
  players.push(player("12", "guild-b"));
  const { client, messages } = setup(t, players);
  const fetchChannel = client.channels.fetch;
  let first = true;
  client.channels.fetch = async (id) => {
    const channel = await fetchChannel(id);
    if (id === "channel-guild-a") {
      const send = channel.send;
      channel.send = async (payload) => {
        if (first) {
          first = false;
          throw new Error("Send failed");
        }
        await send(payload);
      };
    }
    return channel;
  };
  const log = t.mock.method(console, "error", () => {});

  await syncAllPlayers(client);

  assert.equal(log.mock.calls.length, 1);
  assert.equal(messages.get("channel-guild-a")[0].content, undefined);
  assert.equal(messages.get("channel-guild-b")[0].content, undefined);
});
