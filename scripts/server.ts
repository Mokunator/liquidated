import assert from 'node:assert/strict';
import { setTimeout as wait } from 'node:timers/promises';
import { PROTOCOL_VERSION } from '../src/net/protocol.ts';
import { get, post, signIn, startServer, TestAgent, until } from './arenaFixture.ts';

const port = 18790;
let server = await startServer(port);
const agents: TestAgent[] = [];
const agent = (name: string) => { const a = new TestAgent(port, name); agents.push(a); return a; };
try {
  // Quick Play: one person, straight into a match that is already moving.
  const ann = agent('Ann'), began = performance.now();
  await ann.join({ quick: 'any' });
  assert.equal(ann.error, '');
  assert.deepEqual([ann.room!.mode, ann.roster.length, ann.roster.filter(p => p.bot).length], ['tdm', 8, 7]);
  await until(() => ann.state.phase === 'live', 'live match', 5000);
  const seconds = (performance.now() - began) / 1000;
  assert.ok(seconds < 4.5, `${seconds.toFixed(1)} s from click to combat`);
  const ben = agent('Ben');
  await ben.join({ quick: 'any' });
  assert.equal(ben.room!.code, ann.room!.code, 'people are put together');
  await until(() => ann.roster.filter(p => p.bot).length <= 6, 'a bot gives up its seat', 9000);
  assert.ok(ann.state.self && ann.state.self.slot === ann.slot && ben.state.self!.slot === ben.slot, 'each gets only their own state');
  await ann.close(false);
  await wait(300);
  await ann.join({ code: ann.room!.code }, true);
  assert.ok(ann.resumed && ann.error === '', 'a dropped player gets their seat back');

  // Custom rooms.
  const cat = agent('Cat'), dan = agent('Dan');
  await cat.join({ create: { mode: 'duel', map: 'vault', seats: 2, minutes: 3, bots: false, open: false } });
  assert.deepEqual([cat.room!.mode, cat.room!.map, cat.room!.open, cat.room!.name, cat.roster.length], ['duel', 'vault', false, 'Cat’s match', 1]);
  const eve = agent('Eve');
  await eve.lobby();
  assert.ok(eve.rooms.some(r => r.code === ann.room!.code) && !eve.rooms.some(r => r.code === cat.room!.code), 'private rooms are not listed');
  assert.ok(eve.online >= 4, 'online count');
  assert.equal((await get(port, `room?code=${cat.room!.code.toLowerCase()}`)).room.name, 'Cat’s match', 'invite preview');
  await get(port, 'room?code=ZZZZZ', 404);
  await dan.join({ code: cat.room!.code.toLowerCase() });
  assert.equal(dan.room!.code, cat.room!.code);
  const fay = agent('Fay');
  await fay.join({ code: cat.room!.code });
  assert.match(fay.error, /full/);
  await fay.join({ code: 'NOPE2' });
  assert.match(fay.error, /ended/);

  // Chat reaches the right people, and only clean text gets through.
  cat.say('good luck');
  await until(() => dan.chat.length === 1, 'match chat');
  assert.deepEqual([dan.chat[0]!.from, dan.chat[0]!.text, ann.chat.length], ['Cat', 'good luck', 0]);
  cat.say('free coins at scam.xyz');
  await until(() => !!cat.notice, 'link refused');
  assert.match(cat.notice, /Links/);
  ann.say('push left', 'team');
  await until(() => ann.chat.length === 1, 'team chat');
  await wait(60);
  assert.equal(ben.chat.length, ann.roster.find(p => p.name === 'Ben')!.team === ann.roster.find(p => p.name === 'Ann')!.team ? 1 : 0, 'team only');
  eve.say('anyone for a duel?', 'lobby');
  const gus = agent('Gus');
  await until(() => eve.chat.length === 1, 'lobby chat');
  await gus.lobby();
  await until(() => gus.chat.length === 1, 'lobby history');
  assert.equal(dan.chat.length, 1, 'the lobby is not the match');

  // Nothing the page says about itself is believed.
  await fay.open(ticket => ({ type: 'join', version: PROTOCOL_VERSION - 1, ticket, target: { quick: 'any' } }));
  assert.match(fay.error, /new version/);
  await fay.join({ quick: 'ranked' });
  assert.match(fay.error, /wallet/, 'guests cannot play ranked');
  await fay.open(() => ({ type: 'join', version: PROTOCOL_VERSION, ticket: 'forged.ticket', target: { quick: 'any' } }));
  assert.match(fay.error, /Session expired/);
  await post(port, 'leaderboard', { token: ann.token, score: 5000, xp: 99999, level: 50, liquidations: 500 });
  const profile = async (a: TestAgent) => (await get(port, `profile?token=${a.token}`)).profile;
  let mine = await profile(ann);
  assert.deepEqual([mine.stats.level, mine.stats.xp, mine.stats.liquidations, mine.items], [1, 0, 0, []], 'solo scores unlock nothing');
  assert.equal((await get(port, 'leaderboard?board=gauntlet')).rows[0].value, 5000);

  // Wardrobe: free things are free, everything else has to be owned.
  await post(port, 'outfit', { token: ann.token, outfit: { ...mine.outfit, top: 'gilded' } }, 403);
  await post(port, 'outfit', { token: ann.token, outfit: { ...mine.outfit, top: 'hoodie', hat: 'beanie', skins: { rifle: 'woodland' } } });
  mine = await profile(ann);
  assert.deepEqual([mine.outfit.top, mine.outfit.hat, mine.outfit.skins.rifle], ['hoodie', 'beanie', 'woodland']);
  assert.equal((await post(port, 'shop/buy', { token: ann.token, item: 'crown' }, 503)).error, 'Coming soon');
  assert.equal((await post(port, 'shop/buy', { token: ann.token, bundle: 'royal' }, 503)).error, 'Coming soon');
  await post(port, 'shop/buy', { token: ann.token, item: 'cyber' }, 400); // earned, never sold
  assert.deepEqual((await profile(ann)).items, [], 'and nothing changed hands');

  // Two wallets meet in Ranked. A guest's progress follows them to the wallet.
  const old = await signIn(port, ann.token);
  assert.ok(old.merged && old.profile.callsign === 'Ann' && old.profile.outfit.top === 'hoodie', 'guest carried over');
  await get(port, `profile?token=${ann.token}`, 401);
  const hal = agent('Hal'), ivy = agent('Ivy');
  for (const a of [hal, ivy]) {
    a.token = (await signIn(port)).token;
    await post(port, 'profile', { token: a.token, callsign: a.name });
  }
  await hal.join({ quick: 'ranked' });
  await until(() => hal.state.combat && hal.state.phase === 'warmup' && hal.roster.some(p => p.bot), 'sparring while waiting');
  await ivy.join({ quick: 'ranked' });
  assert.notEqual(ivy.room!.code, hal.room!.code, 'nobody is matched with their own connection');

  // A deploy in the middle of a match: what was earned so far is kept.
  const joe = agent('Joe');
  await joe.join({ create: { mode: 'ffa', map: 'mirage', seats: 6, minutes: 5, bots: true, open: true } });
  await until(() => joe.state.phase === 'live', 'match before the restart', 6000);
  await wait(3500);
  const { data } = server;
  await server.stop();
  server = await startServer(port, data);
  mine = await profile(joe);
  assert.ok(mine.stats.xp > 0, 'XP from the interrupted match was banked');
  console.log(`Server: click to combat in ${seconds.toFixed(1)} s, rooms, invites, resume, chat, wardrobe, checkout, ranked queue, guest merge and restart passed.`);
} finally {
  await Promise.allSettled(agents.map(a => a.close()));
  await server.stop();
}
