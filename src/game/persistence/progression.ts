export const MAX_LEVEL = 50;

export function xpToNext(level: number): number {
  return 250 + level * 90;
}

export function rankForLevel(level: number): string {
  if (level >= 40) return 'APEX LIQUIDATOR';
  if (level >= 30) return 'DIAMOND MARKET MAKER';
  if (level >= 20) return 'GOLD WHALE';
  if (level >= 10) return 'SILVER SCALPER';
  return 'BRONZE TRADER';
}

interface Progress { level: number; xp: number }

export function applyXp(stats: Progress, gain: number): boolean {
  const previous = stats.level;
  stats.level = Math.min(MAX_LEVEL, Math.max(1, stats.level));
  stats.xp = Math.max(0, stats.xp) + Math.max(0, gain);
  while (stats.level < MAX_LEVEL && stats.xp >= xpToNext(stats.level)) {
    stats.xp -= xpToNext(stats.level);
    stats.level++;
  }
  if (stats.level === MAX_LEVEL) stats.xp = 0;
  return stats.level > previous;
}

// XP is the remainder *within* a level. Compare snapshots lexicographically:
// a level-up from 330/340 to 15/430 must not retain the previous 330 XP.
export function mergeProgress(stats: Progress, level: number, xp: number): void {
  if (!Number.isSafeInteger(level) || !Number.isSafeInteger(xp) || level < stats.level || xp < 0) return;
  const next = Math.min(level, MAX_LEVEL);
  if (next < stats.level) return; // Preserve legacy careers above the new cap.
  stats.xp = next === MAX_LEVEL ? 0 : Math.min(xpToNext(next) - 1, next === stats.level ? Math.max(stats.xp, xp) : xp);
  stats.level = next;
}
