const test = require("node:test");
const assert = require("node:assert/strict");
const { MessageFlags } = require("discord.js");
const { Player } = require("../src/models/Player.ts");
const { leaderboardCommand } = require("../src/commands/leaderboard.ts");

test("leaderboard scopes, ranking and pagination", async () => {
  const botAvatar = "https://cdn.discordapp.com/avatars/1/bot.png";
  const guildIcon = "https://cdn.discordapp.com/icons/1/guild.png";
  const client = { user: { displayAvatarURL: () => botAvatar } };
  const guild = { id: "guild-a", name: "Guild A", iconURL: () => guildIcon };
  const players = Array.from({ length: 11 }, (_, i) => ({
    discord_guild_id: "guild-a",
    discord_guild_name: "Guild A",
    duolingo_username: `player${i}`,
    streak: 0,
    "total-xp": i,
    languages: []
  }));
  players.push({
    discord_guild_id: "guild-b",
    discord_guild_name: "Guild B",
    duolingo_username: "outsider",
    streak: 100,
    "total-xp": 100,
    languages: []
  });

  const originalFind = Player.find;
  const originalFindOne = Player.findOne;
  Player.find = (filter) => ({
    lean: async () => players.filter((player) =>
      typeof filter.discord_guild_id === "string"
        ? player.discord_guild_id === filter.discord_guild_id
        : !filter.discord_guild_id || player.discord_guild_id !== null
    )
  });
  Player.findOne = () => ({ select: () => ({ lean: async () => null }) });

  try {
    async function run(subcommand, guildId = "guild-a", icon = guildIcon) {
      let payload;
      await leaderboardCommand.execute({
        options: { getSubcommand: () => subcommand },
        user: { id: "owner" },
        client,
        guild: guildId ? { ...guild, id: guildId, iconURL: () => icon } : null,
        guildId,
        reply: async (value) => { payload = value; }
      });
      return payload;
    }

    const local = await run("guild");
    const localEmbed = local.embeds[0].toJSON();
    assert.equal(localEmbed.title, "Guild A Leaderboard");
    assert.equal(localEmbed.thumbnail.url, guildIcon);
    assert.match(localEmbed.description, /player10/);
    assert.match(localEmbed.description, /\*\*1\.\*\* \[player10\]\(https:\/\/www\.duolingo\.com\/profile\/player10\)/);
    assert.doesNotMatch(localEmbed.description, /\[Guild A\]/);
    assert.ok(localEmbed.description.indexOf("player10") < localEmbed.description.indexOf("player9"));
    assert.doesNotMatch(localEmbed.description, /outsider/);
    assert.equal(localEmbed.footer.text, "Page 1 of 2");
    const buttons = local.components[0].toJSON().components;
    assert.equal(buttons[0].disabled, true);
    assert.equal(buttons[1].disabled, false);

    let updated;
    await leaderboardCommand.handleButton({
      customId: buttons[1].custom_id,
      guildId: "guild-a",
      guild,
      client,
      user: { id: "owner" },
      update: async (value) => { updated = value; }
    });
    const secondPage = updated.embeds[0].toJSON();
    assert.equal(secondPage.title, "Guild A Leaderboard");
    assert.equal(secondPage.thumbnail.url, guildIcon);
    assert.match(secondPage.description, /player0/);
    assert.doesNotMatch(secondPage.description, /\[Guild A\]/);
    assert.doesNotMatch(secondPage.description, /outsider/);
    assert.equal(secondPage.footer.text, "Page 2 of 2");
    assert.equal(updated.components[0].toJSON().components[1].disabled, true);

    let rejected;
    await leaderboardCommand.handleButton({
      customId: buttons[1].custom_id,
      guildId: "guild-a",
      user: { id: "other" },
      reply: async (value) => { rejected = value; }
    });
    assert.equal(rejected.flags, MessageFlags.Ephemeral);

    const globalPlayers = await run("player", null);
    assert.match(globalPlayers.embeds[0].toJSON().description, /outsider/);
    assert.match(globalPlayers.embeds[0].toJSON().description, /\[Guild B\] \[outsider\]\(https:\/\/www\.duolingo\.com\/profile\/outsider\)/);
    assert.equal(globalPlayers.embeds[0].toJSON().thumbnail.url, botAvatar);
    const globalGuilds = await run("global-guild", null);
    assert.equal(globalGuilds.embeds[0].toJSON().thumbnail.url, botAvatar);
    const guildDescription = globalGuilds.embeds[0].toJSON().description;
    assert.match(guildDescription, /Guild A/);
    assert.match(guildDescription, /Guild B/);
    assert.ok(guildDescription.indexOf("Guild B") < guildDescription.indexOf("Guild A"));
    assert.equal((await run("guild", null)).flags, MessageFlags.Ephemeral);
    assert.equal((await run("guild", "empty-guild")).embeds[0].toJSON().description, "Nothing to show yet.");
    assert.equal((await run("guild", "guild-a", null)).embeds[0].toJSON().thumbnail, undefined);

    for (let i = 0; i < 10; i += 1) {
      players.push({
        discord_guild_id: `extra-${i}`,
        discord_guild_name: `Extra ${i}`,
        duolingo_username: `extra${i}`,
        streak: 0,
        "total-xp": 0,
        languages: []
      });
    }
    const pagedGuilds = await run("global-guild");
    const nextGuildPage = pagedGuilds.components[0].toJSON().components[1];
    assert.equal(nextGuildPage.disabled, false);
    let updatedGuilds;
    await leaderboardCommand.handleButton({
      customId: nextGuildPage.custom_id,
      guildId: "guild-a",
      guild,
      client,
      user: { id: "owner" },
      update: async (value) => { updatedGuilds = value; }
    });
    assert.equal(updatedGuilds.embeds[0].toJSON().footer.text, "Page 2 of 2");
    assert.equal(updatedGuilds.embeds[0].toJSON().thumbnail.url, botAvatar);

    let legacy;
    await leaderboardCommand.handleButton({
      customId: "leaderboard:guild:0:owner",
      guildId: "guild-a",
      guild,
      client,
      user: { id: "owner" },
      update: async (value) => { legacy = value; }
    });
    assert.equal(legacy.embeds[0].toJSON().title, "Global Guild Leaderboard");
  } finally {
    Player.find = originalFind;
    Player.findOne = originalFindOne;
  }
});

test("jump to the current player or joined guild rank", async () => {
  const client = { user: { displayAvatarURL: () => "https://example.com/bot.png" } };
  const guild = { id: "guild-a", name: "Guild A", iconURL: () => null };
  const players = Array.from({ length: 11 }, (_, i) => ({
    discord_id: i === 0 ? "owner" : `user${i}`,
    discord_guild_id: "guild-a",
    discord_guild_name: "Guild A",
    duolingo_username: `player${i}`,
    streak: 0,
    "total-xp": i,
    languages: []
  }));
  for (let i = 0; i < 10; i += 1) {
    players.push({
      discord_id: `other${i}`,
      discord_guild_id: `guild-${i}`,
      discord_guild_name: `Other ${i}`,
      duolingo_username: `other${i}`,
      streak: 0,
      "total-xp": 1000 + i,
      languages: []
    });
  }
  const originalFind = Player.find;
  const originalFindOne = Player.findOne;
  Player.find = (filter) => ({
    lean: async () => players.filter((player) =>
      typeof filter.discord_guild_id === "string"
        ? player.discord_guild_id === filter.discord_guild_id
        : !filter.discord_guild_id || player.discord_guild_id !== null
    )
  });
  Player.findOne = (filter) => ({
    select: () => ({ lean: async () => players.find((player) => player.discord_id === filter.discord_id) ?? null })
  });

  async function run(subcommand, userId = "owner", currentGuild = guild) {
    let response;
    await leaderboardCommand.execute({
      options: { getSubcommand: () => subcommand },
      user: { id: userId },
      client,
      guild: currentGuild,
      reply: async (value) => { response = value; }
    });
    return response;
  }

  async function jump(response, userId = "owner") {
    const button = response.components[0].toJSON().components.find((item) => item.label === "Jump to rank");
    assert.ok(button);
    let updated;
    let reply;
    await leaderboardCommand.handleButton({
      customId: button.custom_id,
      user: { id: userId },
      client,
      guild,
      update: async (value) => { updated = value; },
      reply: async (value) => { reply = value; }
    });
    return { updated, reply };
  }

  function jumpButton(response) {
    return response.components[0].toJSON().components.find((item) => item.label === "Jump to rank");
  }

  try {
    for (const [command, expectedPage] of [["player", 3], ["guild", 2], ["global-guild", 2]]) {
      const initial = await run(command);
      assert.equal(jumpButton(initial).disabled, false);
      const { updated } = await jump(initial);
      const embed = updated.embeds[0].toJSON();
      assert.match(embed.footer.text, new RegExp(`Page ${expectedPage} of `));
      assert.match(embed.description, command === "global-guild" ? /Guild A/ : /player0/);
      assert.equal(jumpButton(updated).disabled, true);

      const previous = updated.components[0].toJSON().components[0];
      let navigated;
      await leaderboardCommand.handleButton({
        customId: previous.custom_id,
        user: { id: "owner" },
        client,
        guild,
        update: async (value) => { navigated = value; }
      });
      assert.equal(jumpButton(navigated).disabled, false);
    }

    const beforeChange = await run("guild");
    players[0]["total-xp"] = 100;
    const moved = await jump(beforeChange);
    assert.match(moved.updated.embeds[0].toJSON().footer.text, /Page 1 of 2/);
    assert.match(moved.updated.embeds[0].toJSON().description, /\*\*1\.\*\* \[player0\]/);
    assert.equal(jumpButton(moved.updated).disabled, true);
    assert.equal(jumpButton(await run("guild")).disabled, true);

    const unauthorized = await jump(beforeChange, "someone-else");
    assert.equal(unauthorized.reply.flags, MessageFlags.Ephemeral);
    assert.equal(unauthorized.updated, undefined);

    for (const command of ["player", "guild", "global-guild"]) {
      const unlinked = await run(command, "unlinked");
      assert.equal(unlinked.components[0].toJSON().components.length, 2);
    }
    const wrongGuild = await run("guild", "owner", { ...guild, id: "guild-0" });
    assert.equal(wrongGuild.components[0].toJSON().components.length, 2);
    const pending = await run("guild");
    players[0].discord_guild_id = null;
    const missing = await jump(pending);
    assert.equal(missing.reply.flags, MessageFlags.Ephemeral);
    assert.match(missing.reply.embeds[0].toJSON().description, /no longer available/);
    assert.equal((await run("global-guild")).components[0].toJSON().components.length, 2);
  } finally {
    Player.find = originalFind;
    Player.findOne = originalFindOne;
  }
});
