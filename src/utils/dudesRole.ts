import { Guild, Role } from "discord.js";
import { DUOLINGO_GREEN } from "./embeds";

export const DUDES_ROLE_NAME = "DUDES";

export async function ensureDudesRole(guild: Guild): Promise<Role> {
  const existingRole = guild.roles.cache.find((role) => role.name === DUDES_ROLE_NAME);
  if (existingRole) {
    const colorMatches =
      existingRole.hexColor.toLowerCase() === String(DUOLINGO_GREEN).toLowerCase();
    if (existingRole.mentionable && colorMatches) {
      return existingRole;
    }

    return existingRole.edit({
      colors: { primaryColor: DUOLINGO_GREEN, secondaryColor: null, tertiaryColor: null },
      mentionable: true
    });
  }

  return guild.roles.create({
    name: DUDES_ROLE_NAME,
    colors: { primaryColor: DUOLINGO_GREEN },
    mentionable: true
  });
}
