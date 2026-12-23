import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { CATALOG, cleanOutfit, dayNumber, defaultOutfit, featured, isFree, rewardsBetween } from '../src/game/cosmetics/catalog.ts';
import { applyXp, challengesFor, matchXp, ratingChange, seasonOf, tierOf, totalXp } from '../src/game/persistence/progression.ts';
import type { RoundReport, RoundStats } from '../server/src/sim.ts';

// Begin with a database written by the first version of the game.
const root = process.env.LIQUIDATED_DATA_DIR = mkdtempSync(join(tmpdir(), 'liquidated-ledger-'));
const old = new DatabaseSync(join(root, 'liquidated.db'));
old.exec(`
  CREATE TABLE users (wallet TEXT PRIMARY KEY, callsign TEXT NOT NULL, callsign_key TEXT NOT NULL UNIQUE, visor TEXT NOT NULL, armor TEXT NOT NULL,
    headgear TEXT NOT NULL, liquidations INTEGER NOT NULL DEFAULT 0, deaths INTEGER NOT NULL DEFAULT 0, headshots INTEGER NOT NULL DEFAULT 0,
    wins INTEGER NOT NULL DEFAULT 0, matches INTEGER NOT NULL DEFAULT 0, xp INTEGER NOT NULL DEFAULT 0, level INTEGER NOT NULL DEFAULT 1,
    created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
  CREATE TABLE leaderboard (id INTEGER PRIMARY KEY AUTOINCREMENT, callsign TEXT NOT NULL, score INTEGER NOT NULL, created_at INTEGER NOT NULL);
  INSERT INTO users VALUES ('guest_old', 'Veteran', 'veteran', 'crimson', 'arctic', 'cyber', 30, 12, 9, 4, 9, 475, 9, 1, 1);
  INSERT INTO leaderboard (callsign, score, created_at) VALUES ('Veteran', 12000, 1), ('Veteran', 9000, 1);
`);
old.close();
const db = await import('../server/src/db.ts');

const veteran = db.getProfile('guest_old')!;
assert.deepEqual([veteran.stats.liquidations, veteran.stats.level, veteran.stats.xp], [30, 9, 475], 'careers survive the upgrade');
for (const id of ['arctic', 'cyber', 'greaves', 'helmet', 'jersey']) assert.ok(veteran.items.includes(id), `keeps ${id}`);
assert.deepEqual(veteran.outfit, defaultOutfit(), 'everybody starts in the new look');
assert.equal(db.gauntletBoard()[0]!.value, 12000);
assert.ok(db.callsignTaken('VETERAN') && !db.callsignTaken('Veteran', 'guest_old') && db.callsignTaken('kestrel') && !db.callsignTaken('Newcomer'),
  'names are unique, and bots have their own');

let serial = 0;
const stats = (wallet: string, s: Partial<RoundStats> = {}): RoundStats => ({
  wallet, kills: 0, headshots: 0, botKills: 0, botHeadshots: 0, deaths: 0, medals: 0, acrobatic: 0, multi: 0, powers: 0, seconds: 300, place: 1, won: false, ...s,
});
const report = (players: RoundStats[], extra: Partial<RoundReport> = {}): RoundReport => ({
  id: `r${++serial}`, mode: 'tdm', map: 'mirage', rated: false, people: players.length, players, ...extra,
});
const [ann, ben] = ['guest_ann', 'guest_ben'] as const;
db.createProfile(ann, 'Ann');
db.createProfile(ben, 'Ben');

// A match is worth the same however often it is reported, and bots are worth less than people.
const first = report([stats(ann, { kills: 10, headshots: 2, medals: 4, won: true }), stats(ben, { kills: 3, place: 2 })]);
const rewards = db.recordRound('test', first);
assert.equal(rewards.get(ann)!.xp >= 10 * 50 + 30 + 40 + 120 + 150, true);
assert.equal(db.recordRound('test', first).size, 0, 'exactly once');
assert.deepEqual([db.getProfile(ann)!.stats.liquidations, db.getProfile(ann)!.stats.wins, db.getProfile(ann)!.stats.matches], [10, 1, 1]);
const people = matchXp(stats('x', { kills: 10, headshots: 3, won: true }), 2), bots = matchXp(stats('x', { botKills: 10, botHeadshots: 3, won: true }), 1);
const sum = (parts: [string, number][]) => parts.reduce((n, [, xp]) => n + xp, 0);
assert.ok(sum(bots) < sum(people) / 2, `${sum(bots)} against bots, ${sum(people)} against people`);
assert.equal(sum(matchXp(stats('x', { won: true, seconds: 5 }), 2)), 2 + 17, 'a win by early forfeit pays a sliver');

// Levels unlock exactly the items the track promises.
const { before, after, items } = rewards.get(ann)!;
assert.ok(after.level > before.level);
assert.deepEqual(items, rewardsBetween(before.level, after.level).map(i => i.id));
assert.ok(items.every(id => db.ownsItem(ann, id)) && !db.ownsItem(ann, 'crown') && db.ownsItem(ann, 'hoodie'));

// Challenges only move against people.
const today = challengesFor(dayNumber());
assert.ok(today.length === 3 && new Set(today.map(c => c.id)).size === 3);
db.createProfile('guest_solo', 'Solo');
const everything = { kills: 30, headshots: 10, acrobatic: 10, medals: 20, multi: 3, powers: 20, won: true };
const alone = db.recordRound('test', report([stats('guest_solo', { ...everything, botKills: 40 })]));
assert.ok(alone.get('guest_solo')!.challenges.every(c => c.progress === 0), 'bots never count');
const walkover = db.recordRound('test', report([stats('guest_solo', { won: true, seconds: 5 }), stats(ben, { place: 0 })]));
assert.ok(walkover.get('guest_solo')!.challenges.every(c => c.progress === 0), 'neither do walkovers');
const busy = db.recordRound('test', report([stats('guest_solo', everything), stats(ben)]));
const done = busy.get('guest_solo')!.challenges.filter(c => c.progress === c.goal);
assert.ok(done.length >= 1 && busy.get('guest_solo')!.parts.some(([label]) => label === done[0]!.text), 'finished challenges pay out');
const again = db.recordRound('test', report([stats('guest_solo', everything), stats(ben)]));
assert.ok(!again.get('guest_solo')!.parts.some(([label]) => label === done[0]!.text), 'but only once a day');

// Ranked: symmetrical, capped per pair, and never for unrated matches.
const [x, y] = ['WalletX', 'WalletY'] as const;
db.createProfile(x, 'Xan');
db.createProfile(y, 'Yve');
const duel = (winner: string) => report([stats(x, { won: winner === x }), stats(y, { won: winner === y })], { mode: 'ranked', map: 'vault', rated: true });
const rated = db.recordRound('test', duel(x));
assert.deepEqual([rated.get(x)!.ranked!.after, rated.get(y)!.ranked!.after], [1020, 980]);
db.recordRound('test', duel(x)); db.recordRound('test', duel(x));
const high = db.getProfile(x)!.ranked!;
assert.equal(db.recordRound('test', duel(x)).get(x)!.ranked, undefined, 'a fourth game against the same person is unrated');
assert.deepEqual(db.getProfile(x)!.ranked, high);
assert.deepEqual([high.wins, high.losses, high.season], [3, 0, seasonOf()]);
assert.equal(db.rankedBoard()[0]!.callsign, 'Xan');
assert.ok(ratingChange(1000, 1400, 1, 20) > ratingChange(1400, 1000, 1, 20) && ratingChange(1200, 1200, 0.5, 20) === 0);
assert.deepEqual([tierOf(1000).name, tierOf(1500).name, tierOf(1500).next], ['Silver', 'Liquid', null]);

// Weekly board, renames, and a guest moving to a wallet that already has a career.
assert.ok(db.weeklyBoard()[0]!.value >= db.weeklyBoard()[1]!.value);
db.saveGauntlet('Ann', 700);
db.rename(ann, 'Annie');
assert.ok(db.gauntletBoard().some(r => r.callsign === 'Annie' && r.value === 700));
const guest = db.getProfile(ann)!, wallet = db.getProfile(x)!;
assert.ok(db.mergeGuest(ann, x));
const merged = db.getProfile(x)!;
assert.equal(merged.stats.liquidations, guest.stats.liquidations + wallet.stats.liquidations);
assert.equal(totalXp(merged.stats), totalXp(guest.stats) + totalXp(wallet.stats), 'not one point of XP lost');
assert.ok(guest.items.every(id => merged.items.includes(id)) && merged.callsign === 'Xan');
assert.equal(db.getProfile(ann), null);
assert.ok(!db.mergeGuest(ann, y) && !db.mergeGuest(x, y), 'once only, and only from guests');
assert.ok(db.gauntletBoard().some(r => r.callsign === 'Xan' && r.value === 700));

// The catalogue itself.
assert.ok(CATALOG.length >= 60 && new Set(CATALOG.map(i => i.id)).size === CATALOG.length, `${CATALOG.length} items`);
const levels = CATALOG.filter(i => i.source === 'level').map(i => i.level).sort((a, b) => a - b);
assert.ok(new Set(levels).size === levels.length && levels[0] === 2 && levels.at(-1) === 50, 'one reward per rewarded level, from the second to the last');
for (let day = 0; day < 400; day++) assert.equal(new Set(featured(day).map(i => i.slot)).size, 4);
assert.deepEqual(cleanOutfit({ hat: 'tee', top: 'none', shoes: 7, tone: 99, skins: { rifle: 'crown', rail: 'gold' } }).skins, { rail: 'gold' });
assert.equal(cleanOutfit({ hat: 'tee', top: 'none' }).top, 'tee', 'nobody goes out without a shirt');
assert.ok(cleanOutfit({ hat: 'crown', top: 'hoodie' }, isFree).hat === 'none');
const climb = { level: 1, xp: 0 };
applyXp(climb, 1e9);
assert.deepEqual(climb, { level: 50, xp: 0 });

// The daily copy is a complete database, taken while the real one is in use.
await db.backUp();
const copy = new DatabaseSync(join(root, 'backups', `${new Date().getUTCDay()}.db`), { readOnly: true });
assert.deepEqual({ ...copy.prepare('SELECT callsign, level, xp FROM users WHERE wallet = ?').get(x) },
  { callsign: 'Xan', level: merged.stats.level, xp: merged.stats.xp });
copy.close();
db.closeLedger();
console.log(`Ledger: upgrade, daily copy, exactly-once rewards, items, challenges, ranked, boards and guest merge passed (${CATALOG.length} items, ${levels.length} level rewards).`);
