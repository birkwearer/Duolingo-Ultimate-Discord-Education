const test = require("node:test");
const assert = require("node:assert/strict");
const { MessageFlags } = require("discord.js");
const { GuildSettings } = require("../src/models/GuildSettings.ts");
const { Player } = require("../src/models/Player.ts");
const { assignXpCommand } = require("../src/commands/assignXp.ts");

test("/assign-xp assigns each player and pings only the DUDES role", async (t) => {
  const players = [
    { _id: "player-1", discord_id: "member-1", "total-xp": 100 },
    { _id: "player-2", discord_id: "member-2", "total-xp": 500 }
  ];
  const role = { id: "dudes-role", name: "DUDES", mentionable: true, hexColor: "#58cc02" };
  t.mock.method(GuildSettings, "findOne", () => ({
    lean: async () => ({ announcements_channel_id: "channel-id" })
  }));
  t.mock.method(Player, "find", async () => players);
  let operations;
  t.mock.method(Player, "bulkWrite", async (value) => { operations = value; });
  let announcement;
  let deferred;
  let response;
  await assignXpCommand.execute({
    inGuild: () => true,
    guildId: "guild-id",
    guild: {
      id: "guild-id",
      name: "Guild",
      roles: { cache: { find: (predicate) => predicate(role) ? role : undefined } }
    },
    memberPermissions: { has: () => true },
    user: { id: "admin-id" },
    options: { getInteger: () => 50 },
    client: {
      channels: {
        fetch: async () => ({
          isTextBased: () => true,
          send: async (payload) => { announcement = payload; }
        })
      }
    },
    deferReply: async (payload) => { deferred = payload; },
    editReply: async (payload) => { response = payload; }
  });

  assert.equal(announcement.content, "<@&dudes-role>");
  assert.deepEqual(announcement.allowedMentions, { roles: ["dudes-role"] });
  assert.ok(players.every((player) => !announcement.content.includes(`<@${player.discord_id}>`)));
  assert.deepEqual(operations.map((operation) => operation.updateOne.update.$set.assigned_xp), [150, 550]);
  assert.equal(deferred.flags, MessageFlags.Ephemeral);
  assert.equal(response.embeds[0].toJSON().title, "XP Assigned");
});
