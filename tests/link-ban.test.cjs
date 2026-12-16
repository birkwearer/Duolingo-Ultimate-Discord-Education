const test = require("node:test");
const assert = require("node:assert/strict");
const { MessageFlags } = require("discord.js");
const axios = require("axios");
const { Banned } = require("../src/models/Banned.ts");
const { Player } = require("../src/models/Player.ts");
const { linkCommand } = require("../src/commands/link.ts");

const duo = { id: 12345, username: "Duo.User", streak: 1, "total-xp": 10, languages: [] };

function interaction() {
  let response;
  return {
    user: { id: "discord-id", username: "discord-user" },
    options: { getString: () => "duo.user" },
    reply: async (payload) => { response = payload; },
    get response() { return response; }
  };
}

function setup(t, isBanned) {
  const events = [];
  t.mock.method(Banned, "findOne", (filter) => ({ lean: async () => isBanned(filter) ? {} : null }));
  t.mock.method(axios, "get", async () => {
    events.push("duolingo");
    return { data: { users: [duo] } };
  });
  t.mock.method(Player, "findOne", () => ({ lean: async () => null }));
  t.mock.method(Player, "findOneAndUpdate", async () => {
    events.push("link");
    return { _id: "player-id" };
  });
  t.mock.method(Player, "deleteOne", async () => {
    events.push("delete");
    return { deletedCount: 1 };
  });
  t.mock.method(Player, "find", () => ({ lean: async () => [] }));
  return events;
}

test("a banned Discord user is rejected before fetching Duolingo", async (t) => {
  const events = setup(t, (filter) => filter.discord_id === "discord-id");
  const request = interaction();
  await linkCommand.execute(request);
  assert.deepEqual(events, []);
  assert.equal(request.response.flags, MessageFlags.Ephemeral);
  assert.match(request.response.embeds[0].toJSON().description, /banned/);
});

test("a banned Duolingo account cannot be linked by a different Discord user", async (t) => {
  const events = setup(t, (filter) => filter.duolingo_id === duo.id);
  const request = interaction();
  await linkCommand.execute(request);
  assert.deepEqual(events, ["duolingo"]);
  assert.equal(request.response.flags, MessageFlags.Ephemeral);
  assert.match(request.response.embeds[0].toJSON().description, /banned/);
});

test("an unbanned user can link, but a ban inserted during linking removes the new player", async (t) => {
  let banDuringLink = false;
  const events = setup(t, (filter) => !!filter.$or && banDuringLink);
  const request = interaction();
  await linkCommand.execute(request);
  assert.deepEqual(events, ["duolingo", "link"]);
  assert.equal(request.response.flags, MessageFlags.Ephemeral);
  assert.match(request.response.embeds[0].toJSON().title, /Link Complete/);

  banDuringLink = true;
  const raced = interaction();
  await linkCommand.execute(raced);
  assert.deepEqual(events, ["duolingo", "link", "duolingo", "link", "delete"]);
  assert.equal(raced.response.flags, MessageFlags.Ephemeral);
  assert.match(raced.response.embeds[0].toJSON().description, /banned/);
});
