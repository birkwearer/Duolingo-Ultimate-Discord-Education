import axios from "axios";
import { DuolingoLanguage, DuolingoUser, extractFirstUser } from "../types/duolingo";

const duolingoApiBaseUrl =
  process.env.DUOLINGO_API_BASE_URL ?? "https://www.duolingo.com/2017-06-30";

export async function getDuolingoUserByUsername(username: string): Promise<DuolingoUser> {
  const response = await axios.get(`${duolingoApiBaseUrl}/users`, {
    params: { username },
    timeout: 10000
  });

  const user = extractFirstUser(response.data);

  if (!user) {
    throw new Error("Duolingo user was not found.");
  }

  return normalizeUser(user);
}

// The public /2017-06-30/users endpoint returns camelCase fields and a `courses` array
// instead of the legacy keys, so map them onto the shape the rest of the bot expects.
function normalizeUser(raw: DuolingoUser): DuolingoUser {
  const data = raw as any;
  const courses: any[] = Array.isArray(data.courses) ? data.courses : [];

  const languages: DuolingoLanguage[] =
    Array.isArray(data.languages) && data.languages.length > 0
      ? data.languages
      : courses.map((course) => ({
          language: course.learningLanguage,
          language_string: course.title,
          points: course.xp ?? 0
        }));

  const totalXp =
    data["total-xp"] ?? data.totalXp ?? courses.reduce((sum, course) => sum + (course.xp ?? 0), 0);

  return {
    ...raw,
    streak: data.streak ?? data.streakData?.currentStreak?.length ?? 0,
    "total-xp": totalXp,
    languages
  };
}
