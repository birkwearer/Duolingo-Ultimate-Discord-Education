const test = require("node:test");
const assert = require("node:assert/strict");
const { MessageFlags } = require("discord.js");
const { GuildSettings } = require("../src/models/GuildSettings.ts");
const { Player } = require("../src/models/Player.ts");
const { joinCommand } = require("../src/commands/join.ts");
const { DUOLINGO_GREEN } = require("../src/utils/embeds.ts");
const { ensureDudesRole } = require("../src/utils/dudesRole.ts");

test("/join creates the DUDES role and assigns it to the player", async (t) => {
  t.mock.method(GuildSettings, "findOne", () => ({ lean: async () => null }));
  const role = { id: "dudes-role", name: "DUDES", mentionable: true };
  const operations = [];
  const player = {
    discord_guild_id: null,
    save: async () => { operations.push("save"); }
  };
  const originalFindOne = Player.findOne;
  Player.findOne = async () => player;

  try {
    let response;
    await joinCommand.execute({
      inGuild: () => true,
      guild: {
        id: "guild-id",
        name: "Guild",
        ownerId: "owner-id",
        roles: {
          cache: { find: () => undefined },
          create: async (options) => {
            assert.deepEqual(options, {
              name: "DUDES",
              colors: { primaryColor: DUOLINGO_GREEN },
              mentionable: true
            });
            operations.push("create-role");
            return role;
          }
        },
        members: {
          fetch: async () => ({
            roles: {
              cache: { has: () => false },
              add: async (assignedRole) => {
                assert.equal(assignedRole, role);
                operations.push("assign-role");
              }
            }
          })
        }
      },
      user: { id: "player-id" },
      reply: async (payload) => { response = payload; }
    });

    assert.deepEqual(operations, ["create-role", "assign-role", "save"]);
    assert.equal(player.discord_guild_id, "guild-id");
    assert.equal(response.flags, MessageFlags.Ephemeral);
  } finally {
    Player.findOne = originalFindOne;
  }
});

function setupJoin(t, { channel, alreadyJoined = false }) {
  const role = { id: "dudes-role", name: "DUDES", mentionable: true, hexColor: "#58cc02" };
  const player = {
    discord_guild_id: alreadyJoined ? "guild-id" : null,
    discord_username: "player",
    duolingo_username: "learner",
    streak: 12,
    "total-xp": 3456,
    save: async () => {}
  };
  const guild = {
    id: "guild-id",
    name: "Guild",
    ownerId: "owner-id",
    roles: { cache: { find: (predicate) => predicate(role) ? role : undefined } },
    members: { fetch: async () => ({ roles: { cache: { has: () => true } } }) }
  };
  t.mock.method(Player, "findOne", async () => player);
  t.mock.method(GuildSettings, "findOne", () => ({
    lean: async () => channel ? { announcements_channel_id: "channel-id" } : null
  }));
  const replies = [];
  let fetchCount = 0;
  const interaction = {
    inGuild: () => true,
    guild,
    client: {
      channels: { fetch: async () => { fetchCount += 1; return channel; } },
      guilds: { cache: { get: () => guild } }
    },
    user: { id: "player-id" },
    reply: async (payload) => { replies.push(payload); },
    followUp: async (payload) => { replies.push(payload); }
  };
  return { interaction, player, replies, getFetchCount: () => fetchCount };
}

test("/join announces saved XP and streak to the configured updates channel", async (t) => {
  const messages = [];
  const channel = {
    isTextBased: () => true,
    send: async (payload) => { messages.push(payload); }
  };
  const { interaction, player, replies, getFetchCount } = setupJoin(t, { channel });
  await joinCommand.execute(interaction);

  assert.equal(player.discord_guild_id, "guild-id");
  assert.equal(replies[0].flags, MessageFlags.Ephemeral);
  assert.equal(getFetchCount(), 1);
  assert.equal(messages.length, 1);
  assert.equal(messages[0].content, "<@&dudes-role>");
  assert.deepEqual(messages[0].allowedMentions, { roles: ["dudes-role"] });
  const embed = messages[0].embeds[0].toJSON();
  assert.equal(embed.title, "DUDE Update");
  assert.match(embed.description, /Player: \*\*player\*\* \(@learner\)/);
  assert.match(embed.description, /streak: 12/);
  assert.match(embed.description, /total-xp: 3456/);
});

test("/join does not announce again when already joined", async (t) => {
  const channel = { isTextBased: () => true, send: async () => assert.fail("Unexpected announcement") };
  const { interaction, replies, getFetchCount } = setupJoin(t, { channel, alreadyJoined: true });
  await joinCommand.execute(interaction);
  assert.equal(getFetchCount(), 0);
  assert.equal(replies[0].embeds[0].toJSON().title, "Already Joined");
});

test("/join stays successful and reports an unavailable updates channel", async (t) => {
  t.mock.method(console, "error", () => {});
  const channel = { isTextBased: () => true, send: async () => { throw new Error("Missing access"); } };
  const { interaction, player, replies } = setupJoin(t, { channel });
  await joinCommand.execute(interaction);
  assert.equal(player.discord_guild_id, "guild-id");
  assert.equal(replies[0].embeds[0].toJSON().title, "Joined Guild");
  assert.equal(replies[1].flags, MessageFlags.Ephemeral);
  assert.match(replies[1].embeds[0].toJSON().description, /could not be sent/);
});

test("ensureDudesRole updates an existing role to the embed color", async () => {
  const updates = [];
  const existingRole = {
    name: "DUDES",
    mentionable: true,
    hexColor: "#ffffff",
    edit: async (options) => {
      updates.push(options);
      return existingRole;
    }
  };

  const result = await ensureDudesRole({
    roles: { cache: { find: () => existingRole } }
  });

  assert.equal(result, existingRole);
  assert.deepEqual(updates, [{
    colors: { primaryColor: DUOLINGO_GREEN, secondaryColor: null, tertiaryColor: null },
    mentionable: true
  }]);
});
