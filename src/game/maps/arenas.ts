/** Names only, so the front page can say where an invite leads without loading a map. */
export const ARENAS = {
  mirage: 'Mirage Plaza', apex: 'Apex Rooftop', harbour: 'Gold Harbour', vault: 'The Vault', moon: 'Moon Base',
} as const;
export type ArenaId = keyof typeof ARENAS;
