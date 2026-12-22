import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { emptyStats, type PlayerProfile } from '../../src/net/protocol.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', 'data');
const dbFile = join(root, 'liquidated.db');
const legacyFile = join(root, 'profiles.json');

mkdirSync(root, { recursive: true });

const db = new DatabaseSync(dbFile);
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    wallet TEXT PRIMARY KEY,
    callsign TEXT NOT NULL,
    callsign_key TEXT NOT NULL UNIQUE,
    visor TEXT NOT NULL,
    armor TEXT NOT NULL,
    headgear TEXT NOT NULL,
    liquidations INTEGER NOT NULL DEFAULT 0,
    deaths INTEGER NOT NULL DEFAULT 0,
    headshots INTEGER NOT NULL DEFAULT 0,
    wins INTEGER NOT NULL DEFAULT 0,
    matches INTEGER NOT NULL DEFAULT 0,
    xp INTEGER NOT NULL DEFAULT 0,
    level INTEGER NOT NULL DEFAULT 1,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS leaderboard (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    callsign TEXT NOT NULL,
    score INTEGER NOT NULL,
    created_at INTEGER NOT NULL
  );
`);

interface UserRow {
  wallet: string;
  callsign: string;
  visor: PlayerProfile['visor'];
  armor: PlayerProfile['armor'];
  headgear: PlayerProfile['headgear'];
  liquidations: number;
  deaths: number;
  headshots: number;
  wins: number;
  matches: number;
  xp: number;
  level: number;
}

const guests = new Map<string, PlayerProfile>();

function rowToProfile(row: UserRow): PlayerProfile {
  return {
    wallet: row.wallet,
    callsign: row.callsign,
    visor: row.visor,
    armor: row.armor,
    headgear: row.headgear,
    stats: {
      liquidations: row.liquidations,
      deaths: row.deaths,
      headshots: row.headshots,
      wins: row.wins,
      matches: row.matches,
      xp: row.xp,
      level: row.level,
    },
  };
}

function migrateLegacy(): void {
  if (!existsSync(legacyFile)) return;
  const count = db.prepare('SELECT COUNT(*) AS n FROM users').get() as { n: number };
  if (count.n > 0) return;
  try {
    const raw = JSON.parse(readFileSync(legacyFile, 'utf8')) as {
      profiles?: Record<string, PlayerProfile>;
      leaderboard?: Array<{ callsign: string; score: number }>;
    };
    const now = Date.now();
    const insert = db.prepare(`
      INSERT OR IGNORE INTO users (
        wallet, callsign, callsign_key, visor, armor, headgear,
        liquidations, deaths, headshots, wins, matches, xp, level, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const profile of Object.values(raw.profiles ?? {})) {
      insert.run(
        profile.wallet,
        profile.callsign,
        profile.callsign.toLowerCase(),
        profile.visor,
        profile.armor,
        profile.headgear,
        profile.stats.liquidations ?? 0,
        profile.stats.deaths ?? 0,
        profile.stats.headshots ?? 0,
        profile.stats.wins ?? 0,
        profile.stats.matches ?? 0,
        profile.stats.xp ?? 0,
        profile.stats.level ?? 1,
        now,
        now,
      );
    }
    const board = db.prepare('INSERT INTO leaderboard (callsign, score, created_at) VALUES (?, ?, ?)');
    for (const row of raw.leaderboard ?? []) board.run(row.callsign, row.score, now);
  } catch {
    /* keep going with an empty sqlite store */
  }
}

migrateLegacy();

export function isGuestWallet(wallet: string): boolean {
  return wallet.startsWith('guest_');
}

export function getProfile(wallet: string): PlayerProfile | null {
  const guest = guests.get(wallet);
  if (guest) return guest;
  const row = db.prepare('SELECT * FROM users WHERE wallet = ?').get(wallet) as UserRow | undefined;
  return row ? rowToProfile(row) : null;
}

export function callsignTaken(callsign: string, exceptWallet?: string): boolean {
  const needle = callsign.toLowerCase();
  const saved = db.prepare('SELECT wallet FROM users WHERE callsign_key = ?').get(needle) as { wallet: string } | undefined;
  if (saved && saved.wallet !== exceptWallet) return true;
  return [...guests.values()].some((p) => p.callsign.toLowerCase() === needle && p.wallet !== exceptWallet);
}

export function saveProfile(profile: PlayerProfile): PlayerProfile {
  if (isGuestWallet(profile.wallet)) {
    guests.set(profile.wallet, profile);
    return profile;
  }
  const now = Date.now();
  db.prepare(`
    INSERT INTO users (
      wallet, callsign, callsign_key, visor, armor, headgear,
      liquidations, deaths, headshots, wins, matches, xp, level, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(wallet) DO UPDATE SET
      callsign = excluded.callsign,
      callsign_key = excluded.callsign_key,
      visor = excluded.visor,
      armor = excluded.armor,
      headgear = excluded.headgear,
      liquidations = excluded.liquidations,
      deaths = excluded.deaths,
      headshots = excluded.headshots,
      wins = excluded.wins,
      matches = excluded.matches,
      xp = excluded.xp,
      level = excluded.level,
      updated_at = excluded.updated_at
  `).run(
    profile.wallet,
    profile.callsign,
    profile.callsign.toLowerCase(),
    profile.visor,
    profile.armor,
    profile.headgear,
    profile.stats.liquidations,
    profile.stats.deaths,
    profile.stats.headshots,
    profile.stats.wins,
    profile.stats.matches,
    profile.stats.xp ?? 0,
    profile.stats.level ?? 1,
    now,
    now,
  );
  return profile;
}

export function createGuestProfile(cosmetics: Pick<PlayerProfile, 'visor' | 'armor' | 'headgear'>): PlayerProfile {
  const wallet = `guest_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`;
  let callsign = `Guest${Math.floor(1000 + Math.random() * 9000)}`;
  for (let i = 0; i < 8 && callsignTaken(callsign); i++) {
    callsign = `Guest${Math.floor(1000 + Math.random() * 9000)}`;
  }
  return saveProfile({
    wallet,
    callsign,
    visor: cosmetics.visor,
    armor: cosmetics.armor,
    headgear: cosmetics.headgear,
    stats: emptyStats(),
  });
}

export function ensureProfile(wallet: string, callsign: string, cosmetics: Pick<PlayerProfile, 'visor' | 'armor' | 'headgear'>): PlayerProfile {
  const existing = getProfile(wallet);
  if (existing) return existing;
  return saveProfile({
    wallet,
    callsign,
    visor: cosmetics.visor,
    armor: cosmetics.armor,
    headgear: cosmetics.headgear,
    stats: emptyStats(),
  });
}

export function listLeaderboard(): Array<{ callsign: string; score: number }> {
  return db.prepare('SELECT callsign, score FROM leaderboard ORDER BY score DESC, id ASC LIMIT 10').all() as Array<{
    callsign: string;
    score: number;
  }>;
}

export function saveLeaderboard(callsign: string, score: number): void {
  db.prepare('INSERT INTO leaderboard (callsign, score, created_at) VALUES (?, ?, ?)').run(callsign, score, Date.now());
  db.exec(`
    DELETE FROM leaderboard WHERE id NOT IN (
      SELECT id FROM leaderboard ORDER BY score DESC, id ASC LIMIT 10
    )
  `);
}

export function addStats(wallet: string, delta: Partial<PlayerProfile['stats']>): void {
  if (isGuestWallet(wallet)) return;
  const profile = getProfile(wallet);
  if (!profile) return;
  profile.stats.liquidations += delta.liquidations ?? 0;
  profile.stats.deaths += delta.deaths ?? 0;
  profile.stats.headshots += delta.headshots ?? 0;
  profile.stats.wins += delta.wins ?? 0;
  profile.stats.matches += delta.matches ?? 0;
  profile.stats.xp = (profile.stats.xp ?? 0) + (delta.xp ?? 0);
  profile.stats.level = Math.max(profile.stats.level ?? 1, delta.level ?? 1);
  saveProfile(profile);
}
