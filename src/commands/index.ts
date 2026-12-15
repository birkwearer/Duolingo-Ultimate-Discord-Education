import { assignXpCommand } from "./assignXp";
import { joinCommand } from "./join";
import { leaveCommand } from "./leave";
import { leaderboardCommand } from "./leaderboard";
import { linkCommand } from "./link";
import { nudgeCommand } from "./nudge";
import { settingsCommand } from "./settings";
import { statsCommand } from "./stats";
import { ButtonHandler, SlashCommand, UserContextCommand } from "../types/command";

export const slashCommands: SlashCommand[] = [
  assignXpCommand,
  linkCommand,
  joinCommand,
  leaveCommand,
  nudgeCommand,
  settingsCommand,
  statsCommand,
  leaderboardCommand
];

export const userContextCommands: UserContextCommand[] = [];

export const commands = [...slashCommands, ...userContextCommands];

export const slashCommandMap = new Map(slashCommands.map((cmd) => [cmd.data.name, cmd]));
export const userContextCommandMap = new Map(userContextCommands.map((cmd) => [cmd.data.name, cmd]));

export const buttonHandlers: ButtonHandler[] = [leaderboardCommand, nudgeCommand];
