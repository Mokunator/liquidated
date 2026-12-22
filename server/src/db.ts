import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { emptyStats, type PlayerProfile } from '../../src/net/protocol.ts';
import type { RoundReport } from './sim.ts';

// An isolated data directory lets a local gameplay test use the real ledger
// without writing synthetic careers to the developer's database.
const root = process.env.LIQUIDATED_DATA_DIR || join(dirname(fileURLToPath(import.meta.url)), '..', 'data');
const dbFile = join(root, 'liquidated.db');
const legacyFile = join(root, 'profiles.json');

mkdirSync(root, { recursive: true });

const db = new DatabaseSync(dbFile);
db.exec(`
  PRAGMA busy_timeout = 5000;
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS sessions (
    digest TEXT PRIMARY KEY,
    wallet TEXT NOT NULL,
    expires INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS sessions_expiry ON sessions(expires);
  CREATE TABLE IF NOT EXISTS arena_leases (
    region TEXT PRIMARY KEY,
    owner TEXT NOT NULL,
    expires INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS arena_reports (
    id TEXT PRIMARY KEY,
    region TEXT NOT NULL,
    recorded INTEGER NOT NULL
  );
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

export function storeSession(digest: string, wallet: string, expires: number): void {
  db.prepare('DELETE FROM sessions WHERE expires <= ?').run(Date.now());
  db.prepare('INSERT INTO sessions VALUES (?, ?, ?)').run(digest, wallet, expires);
}

export function sessionWallet(digest: string): string | null {
  const row = db.prepare('SELECT wallet FROM sessions WHERE digest = ? AND expires > ?').get(digest, Date.now());
  return row ? String(row.wallet) : null;
}

// One writer on the primary. The lease survives primary restarts, and a late
// heartbeat or release from the previous owner cannot displace a new owner.
export function renewLease(region: string, owner: string, duration: number): boolean {
  const now = Date.now();
  const changed = db.prepare(`
    INSERT INTO arena_leases VALUES (?, ?, ?)
    ON CONFLICT(region) DO UPDATE SET owner=excluded.owner, expires=excluded.expires
    WHERE arena_leases.owner=excluded.owner OR arena_leases.expires <= ?
  `).run(region, owner, now + duration, now);
  return changed.changes === 1;
}

export function releaseLease(region: string, owner: string): void {
  db.prepare('DELETE FROM arena_leases WHERE region=? AND owner=?').run(region, owner);
}

export function leaseOwner(region: string): string | null {
  const row = db.prepare('SELECT owner FROM arena_leases WHERE region=? AND expires > ?').get(region, Date.now());
  return row ? String(row.owner) : null;
}

/** Apply a server result exactly once, including a retry after a lost HTTP
 * response. PvP never writes a score into the Gauntlet high-score board. */
export function recordRound(region: string, report: RoundReport): boolean {
  db.exec('BEGIN IMMEDIATE');
  try {
    const entry = db.prepare('INSERT OR IGNORE INTO arena_reports VALUES (?, ?, ?)').run(report.id, region, Date.now());
    if (entry.changes) {
      for (const { wallet, liquidations, deaths, wins, headshots } of report.players) {
        addStats(wallet, { liquidations, deaths, wins, headshots, matches: 1 });
      }
    }
    db.exec('COMMIT');
    return entry.changes === 1;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export function isGuestWallet(wallet: string): boolean {
  return wallet.startsWith('guest_');
}

export function getProfile(wallet: string): PlayerProfile | null {
  const row = db.prepare('SELECT * FROM users WHERE wallet = ?').get(wallet) as UserRow | undefined;
  return row ? rowToProfile(row) : null;
}

export function callsignTaken(callsign: string, exceptWallet?: string): boolean {
  const needle = callsign.toLowerCase();
  const saved = db.prepare('SELECT wallet FROM users WHERE callsign_key = ?').get(needle) as { wallet: string } | undefined;
  return Boolean(saved && saved.wallet !== exceptWallet);
}

export function saveProfile(profile: PlayerProfile): PlayerProfile {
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

export function createGuestWallet(): string {
  return `guest_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`;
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

// One personal best per callsign, including ledgers with repeated legacy runs.
const topTen = `
  SELECT id, callsign, score FROM (
    SELECT id, callsign, score,
      ROW_NUMBER() OVER (PARTITION BY callsign COLLATE NOCASE ORDER BY score DESC, id ASC) as place
    FROM leaderboard
  ) WHERE place = 1 ORDER BY score DESC, id ASC LIMIT 10`;

export function listLeaderboard(): Array<{ callsign: string; score: number }> {
  return db.prepare(`SELECT callsign, score FROM (${topTen})`).all() as Array<{
    callsign: string;
    score: number;
  }>;
}

export function saveLeaderboard(callsign: string, score: number): void {
  if (score === 0) return;
  db.prepare('INSERT INTO leaderboard (callsign, score, created_at) VALUES (?, ?, ?)').run(callsign, score, Date.now());
  db.exec(`DELETE FROM leaderboard WHERE id NOT IN (SELECT id FROM (${topTen}))`);
}

export function addStats(wallet: string, delta: Partial<PlayerProfile['stats']>): void {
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
