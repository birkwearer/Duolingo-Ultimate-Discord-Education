type ScoreLanguage = {
  points?: number;
};

type ScoreSource = {
  "total-xp"?: number;
  streak?: number;
  languages?: ScoreLanguage[];
};

const LANGUAGE_BONUS_RATE = 0.01;
const STREAK_BONUS_STEP = 100;
const STREAK_BONUS_POINTS = 1000;

function sumNumber(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

export function calculateLeadershipPoints(source: ScoreSource): number {
  const streak = sumNumber(source.streak);
  const streakBonus = Math.floor(streak / STREAK_BONUS_STEP) * STREAK_BONUS_POINTS;
  const basePoints = sumNumber(source["total-xp"]) + streak + streakBonus;

  const languageBonus = (source.languages ?? []).reduce(
    (total, language) => total + sumNumber(language.points) * LANGUAGE_BONUS_RATE,
    0
  );

  return Math.round(basePoints + languageBonus);
}
