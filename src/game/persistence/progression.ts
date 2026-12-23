export const MAX_LEVEL = 50;

export function xpToNext(level: number): number {
  return 250 + level * 90;
}

export function rankForLevel(level: number): string {
  if (level >= 40) return 'COMMANDER';
  if (level >= 30) return 'CAPTAIN';
  if (level >= 20) return 'SERGEANT';
  if (level >= 10) return 'SPECIALIST';
  return 'RECRUIT';
}

export interface Progress { level: number; xp: number }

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

/** XP is stored as the remainder within a level. This is everything ever earned. */
export function totalXp({ level, xp }: Progress): number {
  let total = xp;
  for (let l = 1; l < Math.min(level, MAX_LEVEL); l++) total += xpToNext(l);
  return total;
}

interface Earned {
  kills: number; headshots: number; botKills: number; botHeadshots: number; medals: number; seconds: number; won: boolean;
}

/** Seconds of play before a win pays in full. Trading forfeits is no shortcut. */
export const FULL_MATCH = 45;

/** What a match pays. Bots are worth under a third of a person, so practising
 * against them always helps but never beats playing for real. */
export function matchXp(s: Earned, people: number): [label: string, xp: number][] {
  const parts: [string, number][] = [
    ['Kills', s.kills * 50],
    ['Bot kills', s.botKills * 15],
    ['Headshots', s.headshots * 15 + s.botHeadshots * 5],
    ['Medals', s.medals * 10],
    ['Time played', Math.min(120, Math.round(s.seconds * 0.4))],
    ['Victory', s.won ? Math.round((people > 1 ? 150 : 40) * Math.min(1, s.seconds / FULL_MATCH)) : 0],
  ];
  return parts.filter(([, xp]) => xp > 0);
}

// --- Ranked -------------------------------------------------------------

export const START_RATING = 1000;
const TIERS: readonly [name: string, from: number, color: number][] = [
  ['Bronze', 0, 0xb9774a], ['Silver', 950, 0xb8c6d1], ['Gold', 1050, 0xefb50e],
  ['Platinum', 1150, 0x58d6c4], ['Diamond', 1275, 0x6fb4ff], ['Liquid', 1425, 0xff5a8a],
];
export const RANKED_TIERS = TIERS;

export function tierOf(rating: number): { name: string; color: number; next: number | null } {
  let i = TIERS.length - 1;
  while (i > 0 && rating < TIERS[i]![1]) i--;
  return { name: TIERS[i]![0], color: TIERS[i]![2], next: TIERS[i + 1]?.[1] ?? null };
}

/** Elo. Early games move the rating faster, so it settles within an evening. */
export function ratingChange(mine: number, theirs: number, result: 0 | 0.5 | 1, games: number): number {
  const expected = 1 / (1 + 10 ** ((theirs - mine) / 400));
  return Math.round((games < 10 ? 40 : 24) * (result - expected));
}

/** Seasons are calendar months, UTC. */
export function seasonOf(now = Date.now()): string {
  return new Date(now).toISOString().slice(0, 7);
}
export function seasonName(season: string): string {
  return new Date(`${season}-15T00:00:00Z`).toLocaleString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
}
/** Half the distance back toward the middle: last season counts, but not forever. */
export const carryOver = (rating: number): number => Math.round(START_RATING + (rating - START_RATING) / 2);

// --- Challenges ---------------------------------------------------------

type Metric = 'kills' | 'headshots' | 'acrobatic' | 'medals' | 'powers' | 'won' | 'matches' | 'double' | 'ffa' | 'gungame' | 'duel';
interface ChallengeDef { id: string; text: string; goal: number; metric: Metric }
export const CHALLENGE_XP = 250;
const POOL: readonly (readonly ChallengeDef[])[] = [
  [
    { id: 'play3', text: 'Finish 3 matches', goal: 3, metric: 'matches' },
    { id: 'power8', text: 'Grab 8 power-ups', goal: 8, metric: 'powers' },
    { id: 'ffa1', text: 'Finish a Free-for-All', goal: 1, metric: 'ffa' },
    { id: 'gun1', text: 'Finish a Gun Game', goal: 1, metric: 'gungame' },
    { id: 'duel1', text: 'Finish a 1v1', goal: 1, metric: 'duel' },
  ],
  [
    { id: 'kill15', text: 'Get 15 kills', goal: 15, metric: 'kills' },
    { id: 'kill25', text: 'Get 25 kills', goal: 25, metric: 'kills' },
    { id: 'medal10', text: 'Earn 10 medals', goal: 10, metric: 'medals' },
  ],
  [
    { id: 'head5', text: 'Land 5 headshot kills', goal: 5, metric: 'headshots' },
    { id: 'air5', text: 'Get 5 kills while sliding or airborne', goal: 5, metric: 'acrobatic' },
    { id: 'double1', text: 'Get a double kill', goal: 1, metric: 'double' },
    { id: 'win1', text: 'Win a match', goal: 1, metric: 'won' },
    { id: 'win2', text: 'Win 2 matches', goal: 2, metric: 'won' },
  ],
];

/** The same three for everybody, changing at midnight UTC. */
export function challengesFor(day: number): ChallengeDef[] {
  return POOL.map((group, i) => group[(Math.imul(day + 7 * i + 3, 2654435761) >>> 9) % group.length]!);
}
