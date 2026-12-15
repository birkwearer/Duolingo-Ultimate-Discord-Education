export interface DuolingoLanguage {
  language: string;
  language_string: string;
  points: number;
}

export interface DuolingoUser {
  id: number;
  username: string;
  streak: number;
  "total-xp": number;
  languages: DuolingoLanguage[];
}

interface DuolingoUsersResponse {
  users: DuolingoUser[];
}

export function extractFirstUser(payload: unknown): DuolingoUser | null {
  if (!payload || typeof payload !== "object") {
    return null;
  }

  const body = payload as DuolingoUsersResponse;
  if (!Array.isArray(body.users) || body.users.length === 0) {
    return null;
  }

  return body.users[0] ?? null;
}
