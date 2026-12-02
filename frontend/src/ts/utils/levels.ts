import { abbreviateNumber } from "./numbers";

// Inverse of getTotalXpToReachLevel; level 1 starts at 0 XP and requires 100 XP (+49 per level).
export function getLevelFromTotalXp(totalXp: number): number {
  return Math.floor((Math.sqrt(392 * totalXp + 22801) - 53) / 98);
}

function getLevelMaxXp(level: number): number {
  return 49 * (level - 1) + 100;
}

function getTotalXpToReachLevel(level: number): number {
  return (49 * Math.pow(level, 2) + 53 * level - 102) / 2;
}

export type XPDetails = {
  level: number;
  levelFloat: number;
  levelCurrentXp: number;
  levelMaxXp: number;
  levelProgressPercent: number;
};

export function getXpDetails(totalXp: number): XPDetails {
  const level = getLevelFromTotalXp(totalXp);
  const currentLevelXp = totalXp - getTotalXpToReachLevel(level);
  const levelMaxXp = getLevelMaxXp(level);
  const progress = levelMaxXp > 0 ? currentLevelXp / levelMaxXp : 0;
  const levelFloat = level + progress;
  return {
    level,
    levelFloat,
    levelCurrentXp: currentLevelXp,
    levelMaxXp: levelMaxXp,
    levelProgressPercent: (progress > 1 ? 1 : progress) * 100,
  };
}

export function formatXp(xp: number): string {
  if (xp < 1000) {
    return Math.round(xp).toString();
  } else {
    return abbreviateNumber(xp);
  }
}
