import { execFileSync } from 'node:child_process';
import { setTimeout as wait } from 'node:timers/promises';
import type { ModeId } from '../src/game/modes.ts';
import { startServer, TestAgent } from './arenaFixture.ts';

// Fake players over real sockets, all moving and shooting. Usage: npm run test:load [players] [seconds]
const players = Number(process.argv[2] ?? 120), seconds = Number(process.argv[3] ?? 20), port = 18791;
const server = await startServer(port, undefined, { MAX_PLAYERS: String(players + 10) });
const pid = server.child.pid!;
const cpu = () => {
  const [time] = execFileSync('ps', ['-o', 'time=', '-p', String(pid)]).toString().trim().split('\n');
  return time!.split(':').reduce((total, part) => total * 60 + Number(part), 0);
};
const modes: ModeId[] = ['tdm', 'tdm', 'ffa', 'gungame'];
const agents = Array.from({ length: players }, (_, i) => new TestAgent(port, `Load${i}`));
try {
  const joined: TestAgent[] = [];
  for (const [i, a] of agents.entries()) {
    a.from = `10.0.${i >> 8}.${i & 255}`; // one address may only hold so many connections
    await a.join({ quick: modes[i % modes.length]! });
    if (a.error) throw new Error(a.error);
    joined.push(a);
  }
  let frame = 0;
  const pump = setInterval(() => {
    frame++;
    for (const [i, a] of joined.entries()) a.input({
      yaw: Math.sin(frame / 60 + i) * 3, mz: 1, mx: Math.sin(frame / 30 + i), fire: frame % 9 < 5, jump: frame % 70 === 0, crouch: frame % 70 > 60,
    });
  }, 8);
  await wait(3000);
  const before = cpu(), at = performance.now(), bytes = joined.map(a => a.bytes), frames = joined.map(a => a.snapshots);
  await wait(seconds * 1000);
  const took = (performance.now() - at) / 1000, used = cpu() - before;
  clearInterval(pump);
  const rate = joined.map((a, i) => (a.snapshots - frames[i]!) / took), flow = joined.map((a, i) => (a.bytes - bytes[i]!) / took);
  const mean = (list: number[]) => list.reduce((x, y) => x + y, 0) / list.length;
  const rooms = new Set(joined.map(a => a.room!.code)).size;
  console.log(`${joined.length} players in ${rooms} rooms for ${took.toFixed(0)} s`);
  console.log(`  server CPU        ${(100 * used / took).toFixed(0)}% of one core`);
  console.log(`  snapshots         ${mean(rate).toFixed(1)}/s on average, ${Math.min(...rate).toFixed(1)}/s at worst`);
  console.log(`  traffic           ${(mean(flow) / 1024).toFixed(1)} KB/s each, ${(mean(flow) * 3600 / 1e6).toFixed(0)} MB per player-hour`);
  if (Math.min(...rate) < 27) { console.error('Some players fell behind.'); process.exitCode = 1; }
} finally {
  await Promise.allSettled(agents.map(a => a.close()));
  await server.stop();
}
