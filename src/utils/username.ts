export function exactUsernameRegex(username: string): RegExp {
  return new RegExp(`^${username.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i");
}
