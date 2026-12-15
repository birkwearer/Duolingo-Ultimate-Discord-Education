const test = require("node:test");
const assert = require("node:assert/strict");
const { MessageFlags } = require("discord.js");
const { mongo } = require("mongoose");
const { NudgeCooldown } = require("../src/models/NudgeCooldown.ts");
const { nudgeCommand } = require("../src/commands/nudge.ts");

function mockCooldowns(t) {
  const records = new Map();
  t.mock.method(NudgeCooldown, "findOne", (filter) => ({
    lean: async () => {
      const record = records.get(filter._id);
      return record && record.sent_at > filter.sent_at.$gt ? record : null;
    }
  }));
  t.mock.method(NudgeCooldown, "updateOne", async (filter, update, options) => {
    const record = records.get(filter._id);
    if (options?.upsert) {
      if (record && record.sent_at > filter.sent_at.$lte) {
        throw new mongo.MongoServerError({ message: "Duplicate key", code: 11000 });
      }
      records.set(filter._id, { ...update.$set });
    } else if (record?.claim_id === filter.claim_id) {
      Object.assign(record, update.$set);
    }
  });
  t.mock.method(NudgeCooldown, "deleteOne", async (filter) => {
    if (records.get(filter._id)?.claim_id === filter.claim_id) {
      records.delete(filter._id);
    }
  });
  return records;
}

function buttonInteraction(id, userId, send) {
  const role = { id: "role-id", name: "DUDES", mentionable: true, hexColor: "#58cc02" };
  return {
    id: `interaction-${id}-${userId}`,
    customId: `nudge:${id}`,
    user: { id: userId },
    inGuild: () => true,
    guild: { roles: { cache: { find: (predicate) => predicate(role) ? role : undefined } } },
    channel: { send },
    deferUpdate: async () => {},
    editReply: async () => {}
  };
}

test("/nudge replies ephemerally with the four standard emoji buttons", async (t) => {
  mockCooldowns(t);
  let response;
  await nudgeCommand.execute({
    user: { id: "user-1" },
    reply: async (payload) => { response = payload; }
  });

  assert.equal(response.content, "");
  assert.equal(response.flags, MessageFlags.Ephemeral);
  assert.deepEqual(
    response.components[0].toJSON().components.map((button) => button.emoji.name),
    ["💪", "🥇", "🤝", "⭐"]
  );
});

test("/nudge immediately reports an active cooldown and shows buttons after it expires", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date("2026-01-01T00:00:00Z") });
  const records = mockCooldowns(t);
  records.set("user-1", { sent_at: new Date(), claim_id: "sent" });
  let response;
  const interaction = {
    user: { id: "user-1" },
    reply: async (payload) => { response = payload; }
  };

  t.mock.timers.tick(24 * 60 * 60 * 1000 - 1);
  await nudgeCommand.execute(interaction);
  assert.equal(response.flags, MessageFlags.Ephemeral);
  assert.match(response.embeds[0].toJSON().description, /24 hours/);
  assert.equal(response.components, undefined);

  t.mock.timers.tick(1);
  await nudgeCommand.execute(interaction);
  assert.equal(response.flags, MessageFlags.Ephemeral);
  assert.equal(response.components[0].toJSON().components.length, 4);
});

test("each nudge button sends its message to the current channel mentioning the DUDES role", async (t) => {
  mockCooldowns(t);
  const messages = [];
  for (const id of ["strength", "gold", "teamwork", "star"]) {
    const events = [];
    const interaction = buttonInteraction(id, id, async (payload) => {
      events.push("send");
      messages.push(payload);
    });
    interaction.deferUpdate = async () => { events.push("acknowledge"); };
    const edits = [];
    interaction.editReply = async (payload) => {
      events.push("edit");
      edits.push(payload);
    };
    await nudgeCommand.handleButton(interaction);

    assert.deepEqual(events, ["acknowledge", "edit", "send", "edit"]);
    const buttons = edits[0].components[0].toJSON().components;
    assert.equal(buttons.length, 4);
    assert.ok(buttons.every((button) => button.disabled));
    assert.equal(edits[1].content, "Nudged!");
  }

  assert.equal(new Set(messages.map((message) => message.content)).size, 4);
  for (const message of messages) {
    assert.match(message.content, /^<@&role-id> .+/);
    assert.deepEqual(message.allowedMentions, { roles: ["role-id"] });
  }
});

test("cooldown blocks repeated nudges across servers until 24 hours after sending", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date("2026-01-01T00:00:00Z") });
  const records = mockCooldowns(t);
  const sent = [];
  const errors = [];
  const send = async (payload) => {
    if (sent.length === 0) t.mock.timers.tick(5000);
    sent.push(payload);
  };
  const first = buttonInteraction("strength", "user-1", send);
  const second = buttonInteraction("gold", "user-1", send);
  const secondEdits = [];
  second.guild.id = "different-guild";
  second.followUp = async (payload) => { errors.push(payload); };
  second.editReply = async (payload) => { secondEdits.push(payload); };

  await nudgeCommand.handleButton(first);
  assert.equal(records.get("user-1").sent_at.toISOString(), "2026-01-01T00:00:05.000Z");
  t.mock.timers.tick(24 * 60 * 60 * 1000 - 1);
  await nudgeCommand.handleButton(second);
  assert.equal(sent.length, 1);
  assert.deepEqual(secondEdits, []);
  assert.equal(errors[0].flags, MessageFlags.Ephemeral);
  assert.match(errors[0].embeds[0].toJSON().description, /24 hours/);

  await nudgeCommand.handleButton(buttonInteraction("star", "user-2", send));
  assert.equal(sent.length, 2);
  t.mock.timers.tick(1);
  await nudgeCommand.handleButton(second);
  assert.equal(sent.length, 3);
});

test("failure to disable buttons releases the cooldown without sending", async (t) => {
  const records = mockCooldowns(t);
  let sent = false;
  const interaction = buttonInteraction("strength", "user-1", async () => { sent = true; });
  interaction.editReply = async () => { throw new Error("Cannot edit"); };
  await assert.rejects(nudgeCommand.handleButton(interaction), /Cannot edit/);
  assert.equal(sent, false);
  assert.equal(records.has("user-1"), false);
});

test("a failed send releases the cooldown so the user can retry", async (t) => {
  const records = mockCooldowns(t);
  const failure = new Error("Cannot send");
  const edits = [];
  const interaction = buttonInteraction("strength", "user-1", async () => { throw failure; });
  interaction.editReply = async (payload) => { edits.push(payload); };
  await assert.rejects(
    nudgeCommand.handleButton(interaction),
    failure
  );
  assert.equal(records.has("user-1"), false);
  assert.equal(edits.length, 2);
  assert.ok(edits[0].components[0].toJSON().components.every((button) => button.disabled));
  assert.ok(edits[1].components[0].toJSON().components.every((button) => !button.disabled));
  assert.ok(edits.every((payload) => payload.content !== "Nudged!"));
  let sent = false;
  await nudgeCommand.handleButton(buttonInteraction("gold", "user-1", async () => { sent = true; }));
  assert.equal(sent, true);
});

test("simultaneous clicks from one user only send one nudge", async (t) => {
  mockCooldowns(t);
  let sent = 0;
  let blocked = 0;
  const first = buttonInteraction("strength", "user-1", async () => { sent += 1; });
  const second = buttonInteraction("gold", "user-1", async () => { sent += 1; });
  second.followUp = async () => { blocked += 1; };
  await Promise.all([nudgeCommand.handleButton(first), nudgeCommand.handleButton(second)]);
  assert.equal(sent, 1);
  assert.equal(blocked, 1);
});

test("invalid nudge actions and unavailable guilds return an ephemeral error", async () => {
  for (const interaction of [
    { customId: "nudge:unknown" },
    { customId: "nudge:strength", inGuild: () => false }
  ]) {
    let response;
    await nudgeCommand.handleButton({
      ...interaction,
      reply: async (payload) => { response = payload; }
    });
    assert.equal(response.flags, MessageFlags.Ephemeral);
    assert.ok(response.embeds.length);
  }
});
