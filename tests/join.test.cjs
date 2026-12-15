const test = require("node:test");
const assert = require("node:assert/strict");
const { MessageFlags } = require("discord.js");
const { Player } = require("../src/models/Player.ts");
const { joinCommand } = require("../src/commands/join.ts");
const { DUOLINGO_GREEN } = require("../src/utils/embeds.ts");
const { ensureDudesRole } = require("../src/utils/dudesRole.ts");

test("/join creates the DUDES role and assigns it to the player", async () => {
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
