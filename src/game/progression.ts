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

export function applyXp(level: number, xp: number, gain: number): { level: number; xp: number; leveled: boolean } {
  let nextLevel = Math.max(1, level);
  let nextXp = Math.max(0, xp) + Math.max(0, gain);
  let leveled = false;
  while (nextXp >= xpToNext(nextLevel) && nextLevel < 99) {
    nextXp -= xpToNext(nextLevel);
    nextLevel += 1;
    leveled = true;
  }
  return { level: nextLevel, xp: nextXp, leveled };
}

export function unlockLevel(kind: 'visor' | 'armor' | 'skin', id: string): number {
  if (kind === 'visor' && id === 'gold') return 5;
  if (kind === 'visor' && id === 'violet') return 15;
  if (kind === 'armor' && id === 'desert') return 10;
  if (kind === 'armor' && id === 'arctic') return 20;
  if (kind === 'skin' && id === 'gold') return 25;
  if (kind === 'skin' && id === 'diamond') return 35;
  return 1;
}
