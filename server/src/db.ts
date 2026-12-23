import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { backup, DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import {
  cleanOutfit, dayNumber, defaultOutfit, isFree, itemOf, legacyItems, rewardsBetween, worn, type Outfit,
} from '../../src/game/cosmetics/catalog.ts';
import {
  applyXp, carryOver, CHALLENGE_XP, challengesFor, FULL_MATCH, matchXp, ratingChange, seasonOf, START_RATING, totalXp,
} from '../../src/game/persistence/progression.ts';
import { emptyStats, type Challenge, type MatchReward, type PlayerProfile, type RankedStats } from '../../src/net/protocol.ts';
import { BOT_NAMES } from './bots.ts';
import type { RoundReport, RoundStats } from './sim.ts';

// An isolated data directory lets a local gameplay test use the real ledger
// without writing synthetic careers to the developer's database.
const root = process.env.LIQUIDATED_DATA_DIR || join(dirname(fileURLToPath(import.meta.url)), '..', 'data');
const legacyFile = join(root, 'profiles.json');
mkdirSync(root, { recursive: true });

const db = new DatabaseSync(join(root, 'liquidated.db'));
db.exec(`
  PRAGMA busy_timeout = 5000;
  PRAGMA journal_mode = WAL;
  PRAGMA synchronous = NORMAL;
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

/** All or nothing. A crash halfway through never leaves half a match behind. */
function transaction<T>(work: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = work();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

function importLegacyFile(): void {
  if (!existsSync(legacyFile) || (db.prepare('SELECT COUNT(*) AS n FROM users').get() as { n: number }).n) return;
  try {
    const raw = JSON.parse(readFileSync(legacyFile, 'utf8')) as {
      profiles?: Record<string, { wallet: string; callsign: string; armor?: string; headgear?: string; stats: Partial<PlayerProfile['stats']> }>;
      leaderboard?: Array<{ callsign: string; score: number }>;
    };
    const now = Date.now();
    const insert = db.prepare(`INSERT OR IGNORE INTO users (wallet, callsign, callsign_key, visor, armor, headgear,
      liquidations, deaths, headshots, wins, matches, xp, level, created_at, updated_at) VALUES (?, ?, ?, 'gold', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    for (const { wallet, callsign, armor, headgear, stats } of Object.values(raw.profiles ?? {})) {
      const s = { ...emptyStats(), ...stats };
      insert.run(wallet, callsign, callsign.toLowerCase(), armor ?? 'obsidian', headgear ?? 'helmet',
        s.liquidations, s.deaths, s.headshots, s.wins, s.matches, s.xp, s.level, now, now);
    }
    const board = db.prepare('INSERT INTO leaderboard (callsign, score, created_at) VALUES (?, ?, ?)');
    for (const row of raw.leaderboard ?? []) board.run(row.callsign, row.score, now);
  } catch { /* keep going with an empty store */ }
}
importLegacyFile();

// Numbered steps, each applied once. Never edit one that has shipped.
const MIGRATIONS: (() => void)[] = [
  () => {
    db.exec(`
      ALTER TABLE users ADD COLUMN outfit TEXT;
      CREATE TABLE items (
        wallet TEXT NOT NULL, item TEXT NOT NULL, source TEXT NOT NULL, acquired INTEGER NOT NULL,
        PRIMARY KEY (wallet, item)
      ) WITHOUT ROWID;
      CREATE TABLE weekly (
        week TEXT NOT NULL, wallet TEXT NOT NULL,
        xp INTEGER NOT NULL DEFAULT 0, kills INTEGER NOT NULL DEFAULT 0, wins INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (week, wallet)
      ) WITHOUT ROWID;
      CREATE TABLE ranked (
        season TEXT NOT NULL, wallet TEXT NOT NULL, rating INTEGER NOT NULL,
        wins INTEGER NOT NULL DEFAULT 0, losses INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (season, wallet)
      ) WITHOUT ROWID;
      CREATE TABLE ranked_pairs (
        day INTEGER NOT NULL, a TEXT NOT NULL, b TEXT NOT NULL, games INTEGER NOT NULL,
        PRIMARY KEY (day, a, b)
      ) WITHOUT ROWID;
      CREATE TABLE challenges (
        day INTEGER NOT NULL, wallet TEXT NOT NULL, id TEXT NOT NULL, progress INTEGER NOT NULL,
        PRIMARY KEY (day, wallet, id)
      ) WITHOUT ROWID;
    `);
    // Everybody who wore the first version's armour gets to keep it.
    const grant = db.prepare(`INSERT OR IGNORE INTO items VALUES (?, ?, 'founder', ?)`);
    const users = db.prepare('SELECT wallet, armor, headgear, level FROM users').all() as { wallet: string; armor: string; headgear: string; level: number }[];
    for (const { wallet, armor, headgear, level } of users) {
      for (const id of [...legacyItems(armor, headgear), ...rewardsBetween(0, level).map(item => item.id)]) grant.run(wallet, id, Date.now());
    }
  },
];
const { user_version: version } = db.prepare('PRAGMA user_version').get() as { user_version: number };
for (let v = version; v < MIGRATIONS.length; v++) transaction(() => {
  MIGRATIONS[v]!();
  db.exec(`PRAGMA user_version = ${v + 1}`);
});

// --- Sessions -----------------------------------------------------------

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

// --- Profiles -----------------------------------------------------------

export const isGuestWallet = (wallet: string): boolean => wallet.startsWith('guest_');
export const createGuestWallet = (): string => `guest_${randomBytes(12).toString('hex')}`;

interface UserRow {
  wallet: string; callsign: string; outfit: string | null;
  liquidations: number; deaths: number; headshots: number; wins: number; matches: number; xp: number; level: number;
}
const userRow = (wallet: string) => db.prepare('SELECT * FROM users WHERE wallet = ?').get(wallet) as UserRow | undefined;

function itemsOf(wallet: string): string[] {
  return (db.prepare('SELECT item FROM items WHERE wallet = ? ORDER BY acquired, item').all(wallet) as { item: string }[])
    .map(row => row.item).filter(id => itemOf(id));
}

function parseOutfit(stored: string | null, owned: readonly string[]): Outfit {
  let value: unknown = null;
  try { value = stored && JSON.parse(stored); } catch { /* dress them in the default */ }
  return cleanOutfit(value, id => isFree(id) || owned.includes(id));
}

export function getProfile(wallet: string): PlayerProfile | null {
  const row = userRow(wallet);
  if (!row) return null;
  const items = itemsOf(wallet);
  const { callsign, liquidations, deaths, headshots, wins, matches, xp, level } = row;
  return {
    wallet, callsign, items, outfit: parseOutfit(row.outfit, items),
    stats: { liquidations, deaths, headshots, wins, matches, xp, level },
    ranked: rankedOf(wallet), challenges: challengesOf(wallet),
  };
}

export function callsignTaken(callsign: string, exceptWallet?: string): boolean {
  const saved = db.prepare('SELECT wallet FROM users WHERE callsign_key = ?').get(callsign.toLowerCase()) as { wallet: string } | undefined;
  return saved ? saved.wallet !== exceptWallet : BOT_NAMES.some(name => name.toLowerCase() === callsign.toLowerCase());
}

export function createProfile(wallet: string, callsign: string): void {
  const now = Date.now();
  db.prepare(`INSERT INTO users (wallet, callsign, callsign_key, visor, armor, headgear, outfit, created_at, updated_at)
    VALUES (?, ?, ?, 'gold', 'obsidian', 'helmet', ?, ?, ?)`).run(wallet, callsign, callsign.toLowerCase(), JSON.stringify(defaultOutfit()), now, now);
}

export function rename(wallet: string, callsign: string): void {
  transaction(() => {
    const before = userRow(wallet);
    if (!before) return;
    db.prepare('UPDATE users SET callsign = ?, callsign_key = ?, updated_at = ? WHERE wallet = ?')
      .run(callsign, callsign.toLowerCase(), Date.now(), wallet);
    db.prepare('UPDATE leaderboard SET callsign = ? WHERE callsign = ? COLLATE NOCASE').run(callsign, before.callsign);
  });
}

/** Refuses rather than quietly undressing somebody: the caller finds out which
 * item they don't own. */
export function saveOutfit(wallet: string, value: unknown): { outfit: Outfit } | { missing: string } {
  const outfit = cleanOutfit(value), owned = itemsOf(wallet);
  const missing = worn(outfit).find(id => !isFree(id) && !owned.includes(id));
  if (missing) return { missing };
  db.prepare('UPDATE users SET outfit = ?, updated_at = ? WHERE wallet = ?').run(JSON.stringify(outfit), Date.now(), wallet);
  return { outfit };
}

export function grantItems(wallet: string, ids: readonly string[], source: string): string[] {
  const insert = db.prepare('INSERT OR IGNORE INTO items VALUES (?, ?, ?, ?)');
  return ids.filter(id => itemOf(id) && !isFree(id) && insert.run(wallet, id, source, Date.now()).changes === 1);
}

export const ownsItem = (wallet: string, id: string): boolean =>
  isFree(id) || !!db.prepare('SELECT 1 FROM items WHERE wallet = ? AND item = ?').get(wallet, id);

// --- Matches ------------------------------------------------------------

/** ISO week, so every week starts on Monday, UTC. */
export function weekOf(now = Date.now()): string {
  const d = new Date(now);
  const thursday = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 3 - (d.getUTCDay() + 6) % 7));
  const week = 1 + Math.round((thursday.getTime() - Date.UTC(thursday.getUTCFullYear(), 0, 4)) / 604_800_000 + ((new Date(Date.UTC(thursday.getUTCFullYear(), 0, 4)).getUTCDay() + 6) % 7 - 3) / 7);
  return `${thursday.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}

function challengesOf(wallet: string, day = dayNumber()): Challenge[] {
  const rows = db.prepare('SELECT id, progress FROM challenges WHERE day = ? AND wallet = ?').all(day, wallet) as { id: string; progress: number }[];
  return challengesFor(day).map(({ id, text, goal }) => ({
    id, text, goal, xp: CHALLENGE_XP, progress: Math.min(goal, rows.find(row => row.id === id)?.progress ?? 0),
  }));
}

/** Only play against people counts. Returns the challenges finished just now. */
function advanceChallenges(wallet: string, s: RoundStats, report: RoundReport, day: number): Challenge[] {
  if (report.people < 2) return [];
  const finished = s.place > 0 && s.seconds >= FULL_MATCH ? 1 : 0;
  const gains = {
    kills: s.kills, headshots: s.headshots, acrobatic: s.acrobatic, medals: s.medals, powers: s.powers, won: s.won ? finished : 0,
    matches: finished, double: s.multi >= 2 ? 1 : 0, ffa: report.mode === 'ffa' ? finished : 0,
    gungame: report.mode === 'gungame' ? finished : 0, duel: report.mode === 'duel' || report.mode === 'ranked' ? finished : 0,
  };
  const save = db.prepare(`INSERT INTO challenges VALUES (?, ?, ?, ?)
    ON CONFLICT(day, wallet, id) DO UPDATE SET progress = excluded.progress`);
  const done: Challenge[] = [], before = challengesOf(wallet, day);
  challengesFor(day).forEach(({ id, goal, metric }, i) => {
    const was = before[i]!, gain = gains[metric];
    if (!gain || was.progress >= goal) return;
    const progress = Math.min(goal, was.progress + gain);
    save.run(day, wallet, id, progress);
    if (progress >= goal) done.push({ ...was, progress });
  });
  return done;
}

function rankedOf(wallet: string, season = seasonOf()): RankedStats | null {
  const row = db.prepare('SELECT season, rating, wins, losses FROM ranked WHERE wallet = ? AND season = ?').get(wallet, season);
  return row ? { ...row } as unknown as RankedStats : null;
}

/** Where somebody starts this season: halfway back from where they left off. */
export function ratingOf(wallet: string): number {
  const now = rankedOf(wallet);
  if (now) return now.rating;
  const last = db.prepare('SELECT rating FROM ranked WHERE wallet = ? ORDER BY season DESC LIMIT 1').get(wallet) as { rating: number } | undefined;
  return last ? carryOver(last.rating) : START_RATING;
}

const PAIR_LIMIT = 3;

/** Two friends trading wins would top the board by dinner, so only the first few
 * games a day between the same two people are rated. */
function rate(report: RoundReport): Map<string, NonNullable<MatchReward['ranked']>> {
  const changes = new Map<string, NonNullable<MatchReward['ranked']>>();
  if (!report.rated || report.players.length !== 2) return changes;
  const [a, b] = [...report.players].sort((x, y) => x.wallet < y.wallet ? -1 : 1) as [RoundStats, RoundStats];
  const day = dayNumber(), season = seasonOf();
  const { games } = db.prepare(`INSERT INTO ranked_pairs VALUES (?, ?, ?, 1)
    ON CONFLICT(day, a, b) DO UPDATE SET games = games + 1 RETURNING games`).get(day, a.wallet, b.wallet) as { games: number };
  if (games > PAIR_LIMIT) return changes;
  const start = [a, b].map(p => ({ rating: ratingOf(p.wallet), games: (r => r ? r.wins + r.losses : 0)(rankedOf(p.wallet)) }));
  const save = db.prepare(`INSERT INTO ranked VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(season, wallet) DO UPDATE SET rating = excluded.rating, wins = wins + excluded.wins, losses = losses + excluded.losses`);
  [a, b].forEach((p, i) => {
    const mine = start[i]!, other = [a, b][1 - i]!;
    const after = Math.max(100, mine.rating + ratingChange(mine.rating, start[1 - i]!.rating, p.won ? 1 : other.won ? 0 : 0.5, mine.games));
    save.run(season, p.wallet, after, p.won ? 1 : 0, other.won ? 1 : 0);
    changes.set(p.wallet, { before: mine.rating, after, season });
  });
  return changes;
}

/** Apply a server result exactly once, even if it is reported again. This is the
 * only way anybody gains XP, levels, items or rating. */
export function recordRound(region: string, report: RoundReport): Map<string, MatchReward> {
  const rewards = new Map<string, MatchReward>();
  transaction(() => {
    if (!db.prepare('INSERT OR IGNORE INTO arena_reports VALUES (?, ?, ?)').run(report.id, region, Date.now()).changes) return;
    const ratings = rate(report), week = weekOf(), day = dayNumber();
    const career = db.prepare(`UPDATE users SET liquidations = liquidations + ?, deaths = deaths + ?, headshots = headshots + ?,
      wins = wins + ?, matches = matches + ?, xp = ?, level = ?, updated_at = ? WHERE wallet = ?`);
    const board = db.prepare(`INSERT INTO weekly VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(week, wallet) DO UPDATE SET xp = xp + excluded.xp, kills = kills + excluded.kills, wins = wins + excluded.wins`);
    for (const s of report.players) {
      const row = userRow(s.wallet);
      if (!row) continue;
      const parts = matchXp(s, report.people), done = advanceChallenges(s.wallet, s, report, day);
      for (const c of done) parts.push([c.text, c.xp]);
      const xp = parts.reduce((sum, [, n]) => sum + n, 0);
      const before = { level: row.level, xp: row.xp }, after = { ...before };
      applyXp(after, xp);
      career.run(s.kills + s.botKills, s.deaths, s.headshots + s.botHeadshots, s.won ? 1 : 0, s.place > 0 ? 1 : 0,
        after.xp, after.level, Date.now(), s.wallet);
      if (xp) board.run(week, s.wallet, xp, s.kills, s.won && report.people > 1 ? 1 : 0);
      const items = grantItems(s.wallet, rewardsBetween(before.level, after.level).map(item => item.id), 'level');
      const ranked = ratings.get(s.wallet);
      rewards.set(s.wallet, { xp, parts, before, after, items, challenges: challengesOf(s.wallet, day), ...ranked && { ranked } });
    }
  });
  return rewards;
}

// --- Leaderboards -------------------------------------------------------

export interface BoardRow { callsign: string; value: number; detail?: string }

export function weeklyBoard(limit = 25): BoardRow[] {
  return db.prepare(`SELECT u.callsign, w.xp AS value, w.kills || ' kills' AS detail FROM weekly w JOIN users u USING (wallet)
    WHERE w.week = ? ORDER BY w.xp DESC, w.wallet LIMIT ?`).all(weekOf(), limit) as unknown as BoardRow[];
}

export function rankedBoard(limit = 25): BoardRow[] {
  return db.prepare(`SELECT u.callsign, r.rating AS value, r.wins || 'W ' || r.losses || 'L' AS detail FROM ranked r JOIN users u USING (wallet)
    WHERE r.season = ? ORDER BY r.rating DESC, r.wins DESC LIMIT ?`).all(seasonOf(), limit) as unknown as BoardRow[];
}

// One personal best per callsign, including ledgers with repeated legacy runs.
const topTen = `
  SELECT id, callsign, score FROM (
    SELECT id, callsign, score,
      ROW_NUMBER() OVER (PARTITION BY callsign COLLATE NOCASE ORDER BY score DESC, id ASC) as place
    FROM leaderboard
  ) WHERE place = 1 ORDER BY score DESC, id ASC LIMIT 25`;

export function gauntletBoard(): BoardRow[] {
  return db.prepare(`SELECT callsign, score AS value FROM (${topTen})`).all() as unknown as BoardRow[];
}

/** Solo scores come from the page, so they are only ever this: a number on its
 * own board, worth nothing anywhere else. */
export function saveGauntlet(callsign: string, score: number): void {
  if (score <= 0) return;
  transaction(() => {
    db.prepare('INSERT INTO leaderboard (callsign, score, created_at) VALUES (?, ?, ?)').run(callsign, score, Date.now());
    db.exec(`DELETE FROM leaderboard WHERE id NOT IN (SELECT id FROM (${topTen}))`);
  });
}

// --- Guest to wallet ----------------------------------------------------

/** Everything a guest earned moves to the wallet, once. The guest is gone
 * afterwards, so the same progress cannot be handed to a second wallet. */
export function mergeGuest(guest: string, wallet: string): boolean {
  if (!isGuestWallet(guest) || isGuestWallet(wallet)) return false;
  return transaction(() => {
    const from = userRow(guest), to = userRow(wallet);
    if (!from) return false;
    db.prepare(`INSERT INTO items SELECT ?, item, source, acquired FROM items WHERE wallet = ? ON CONFLICT DO NOTHING`).run(wallet, guest);
    db.prepare(`INSERT INTO weekly SELECT week, ?, xp, kills, wins FROM weekly WHERE wallet = ?
      ON CONFLICT(week, wallet) DO UPDATE SET xp = xp + excluded.xp, kills = kills + excluded.kills, wins = wins + excluded.wins`).run(wallet, guest);
    db.prepare(`INSERT INTO challenges SELECT day, ?, id, progress FROM challenges WHERE wallet = ?
      ON CONFLICT(day, wallet, id) DO UPDATE SET progress = MAX(progress, excluded.progress)`).run(wallet, guest);
    for (const table of ['items', 'weekly', 'challenges', 'sessions']) db.prepare(`DELETE FROM ${table} WHERE wallet = ?`).run(guest);
    if (!to) {
      db.prepare('UPDATE users SET wallet = ?, updated_at = ? WHERE wallet = ?').run(wallet, Date.now(), guest);
      return true;
    }
    const progress = { level: to.level, xp: to.xp };
    applyXp(progress, totalXp(from));
    db.prepare(`UPDATE users SET liquidations = liquidations + ?, deaths = deaths + ?, headshots = headshots + ?, wins = wins + ?,
      matches = matches + ?, xp = ?, level = ?, updated_at = ? WHERE wallet = ?`).run(from.liquidations, from.deaths, from.headshots,
      from.wins, from.matches, progress.xp, progress.level, Date.now(), wallet);
    grantItems(wallet, rewardsBetween(0, progress.level).map(item => item.id), 'level');
    db.prepare('UPDATE leaderboard SET callsign = ? WHERE callsign = ? COLLATE NOCASE').run(to.callsign, from.callsign);
    db.prepare('DELETE FROM users WHERE wallet = ?').run(guest);
    return true;
  });
}

/** One copy for each day of the week, next to the live file. Pages are copied in
 * the background, so nobody in a match notices. A lost disk is the host's to undo. */
export async function backUp(): Promise<void> {
  const folder = join(root, 'backups');
  mkdirSync(folder, { recursive: true });
  await backup(db, join(folder, `${new Date().getUTCDay()}.db`));
}

export function closeLedger(): void {
  db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
  db.close();
}
