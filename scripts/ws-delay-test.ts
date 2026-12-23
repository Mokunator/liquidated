import assert from 'node:assert/strict';
import { createServer as http } from 'node:http';
import { createServer, connect, type Server, type Socket, type AddressInfo } from 'node:net';
import { once } from 'node:events';
import { attachArena } from '../server/src/arena.ts';
import { Tickets } from '../server/src/tickets.ts';
import { TICK_DT } from '../src/game/constants.ts';
import { Player } from '../src/game/entities/player.ts';
import { defaultOutfit } from '../src/game/cosmetics/catalog.ts';
import { loadMap } from '../src/game/maps/map.ts';
import { PROTOCOL_VERSION, emptySnapshot } from '../src/net/protocol.ts';
import {
  BIN_EVENT, BIN_PONG, BIN_SNAPSHOT, decodeEvent, decodePingTime, decodeSnapshot, encodeInput, encodePing,
} from '../src/net/binary.ts';
import { Prediction } from '../src/net/prediction.ts';
import { SnapshotBuffer } from '../src/net/snapshots.ts';

async function listen(server: Server, port = 0): Promise<number> {
  server.listen(port, '127.0.0.1');
  await once(server, 'listening');
  return (server.address() as AddressInfo).port;
}

// The argument is an end-to-end RTT, not the delay on each direction. TCP
// stalls can be injected without ever reordering the bytes of a WebSocket.
async function proxy(upstreamPort: number, rtt: number, port = 0, stall = 0) {
  const sockets = new Set<Socket>();
  const server = createServer(client => {
    const upstream = connect(upstreamPort, '127.0.0.1');
    function pipe(a: Socket, b: Socket) {
      a.setNoDelay(true);
      sockets.add(a);
      let next = 0, count = 0;
      a.on('data', chunk => {
        const now = performance.now();
        next = Math.max(next, now + rtt / 2 + (++count % 31 === 0 ? stall : 0));
        setTimeout(() => { if (!b.destroyed) b.write(chunk); }, Math.ceil(next - now));
      });
      a.on('error', () => a.destroy());
      a.on('close', () => { sockets.delete(a); b.destroy(); });
    }
    pipe(client, upstream);
    pipe(upstream, client);
  });
  return {
    port: await listen(server, port),
    close() { for (const s of sockets) s.destroy(); server.close(); },
  };
}

async function duel(rtt: number, stall: number) {
  const server = http();
  const tickets = new Tickets(undefined);
  const arena = attachArena(server, {
    region: 'test', allowed: () => true, report: () => new Map(),
    authenticate: ticket => tickets.redeem(ticket, 'test'),
  });
  const link = await proxy(await listen(server), rtt, 0, stall);
  const a = new WebSocket(`ws://127.0.0.1:${link.port}/arena`);
  const b = new WebSocket(`ws://127.0.0.1:${link.port}/arena`);
  const local = new Player(), prediction = new Prediction(local);
  const frames = new SnapshotBuffer(), map = loadMap('apex');
  const remote = emptySnapshot();
  const pings: number[] = [];
  let start = 0, nextInput = 0, mover = -1, moved = false, shot = 0, confirmed = 0;
  let scored = false, death = false, immediate = false, code = '', placed = false;
  let pump: ReturnType<typeof setInterval> | undefined;
  try {
    await new Promise<void>((resolve, reject) => {
      const deadline = setTimeout(() => reject(new Error(`Timed out at ${rtt} ms: ${JSON.stringify({mover, moved, shot, confirmed, scored, death})}`)), 9000);
      const done = () => { clearTimeout(deadline); resolve(); };
      for (const [i, ws] of [a, b].entries()) {
        ws.binaryType = 'arraybuffer';
        ws.onerror = () => reject(new Error(`Client ${i} connection error`));
        ws.onmessage = ({ data }) => {
          try {
            if (typeof data === 'string') {
              const msg = JSON.parse(data);
              if (msg.type === 'error') throw new Error(msg.message);
              if (msg.type === 'joined') {
                if (i === 0) mover = msg.slot;
                code = msg.room.code;
              }
              // The second player follows the first into the room they made.
              if (msg.type === 'welcome' ? i === 0 : msg.type === 'joined' && i === 0) {
                const who = msg.type === 'welcome' ? 0 : 1;
                const ticket = tickets.issue({ wallet: `guest_${who}`, callsign: `Test${who}`, outfit: defaultOutfit(), level: 1, rating: 1000 }, 'test');
                const target = who ? { code } : { create: { mode: 'duel', map: 'apex', seats: 2, minutes: 2, bots: false, open: false } };
                const send = () => {
                  const socket = who ? b : a;
                  socket.send(JSON.stringify({ type: 'join', version: PROTOCOL_VERSION, ticket, target, primary: 'rifle', secondary: 'deagle' }));
                  socket.send(encodePing(performance.now()));
                };
                if (!who || b.readyState === WebSocket.OPEN) send();
                else b.onopen = send;
              }
              return;
            }
            const type = new Uint8Array(data)[0], now = performance.now();
            if (type === BIN_PONG) {
              pings.push(now - decodePingTime(data));
              return;
            }
            if (type === BIN_EVENT) {
              const e = decodeEvent(data);
              if (e.killed && i === 0) {
                assert.equal(e.attacker, mover);
                assert.equal(confirmed, 0, 'duplicate kill');
                confirmed = now;
              }
              return;
            }
            if (type !== BIN_SNAPSHOT) return;
            if (i === 1) {
              decodeSnapshot(data, remote);
              const target = remote.fighters[1 - mover];
              if (target?.active && !target.alive && target.deaths === 1) death = true;
              return;
            }
            const f = frames.push(data, now);
            if (f.phase !== 'live') return;
            if (!placed) {
              // Face to face down an open lane, wherever the spawns were.
              placed = true;
              for (const s of arena.rooms.find(code)!.sim.bodies) if (s) {
                Object.assign(s.player.pos, { x: 0, y: 0.04, z: s.id === mover ? -330 : 330 });
                s.history.clear();
              }
              return;
            }
            const me = f.fighters[mover]!, self = f.self!;
            if (!start && Math.abs(self.z + 330) > 1) return;
            prediction.reconcile(self, f.t, true, map);
            scored ||= me.kills === 1 && me.score === 1;
            if (scored && death && confirmed && now > confirmed + 100) {
              assert.equal(f.fighters[1 - mover]!.alive, false);
              assert.ok(self.ack > 0 && self.z > -310 && self.z < -200, `authoritative movement ${self.z}`);
              done();
            }
            if (start) return;
            nextInput = start = now;
            pump = setInterval(() => {
              const time = performance.now();
              while (nextInput <= time) {
                const cmd = prediction.begin();
                cmd.yaw = Math.PI;
                cmd.slot = nextInput === start ? 2 : 0;
                cmd.mz = nextInput - start <= 310 ? 1 : 0;
                cmd.fire = !shot && nextInput - start > 750;
                const z = local.pos.z, mag = local.weapons.deagle.mag;
                const fired = prediction.predict(cmd, map);
                if (nextInput === start) moved = Math.abs(local.pos.z - z) > 0;
                if (fired) { shot = time; immediate = local.state.mag === mag - 1 && !confirmed; }
                a.send(encodeInput(cmd));
                nextInput += TICK_DT * 1000;
              }
            }, 3);
          } catch (err) { clearTimeout(deadline); reject(err); }
        };
      }
    });
    const measured = Math.round(pings.reduce((a, b) => a + b, 0) / pings.length);
    assert.ok(Math.abs(measured - rtt) < 38, `expected ${rtt} ms, measured ${measured} ms`);
    assert.ok(moved && immediate && confirmed >= shot + rtt - 6);
    assert.equal(prediction.snaps, 0);
    console.log({ rtt, measured, stall, prediction: 'same input tick', killConfirmMs: Math.round(confirmed - shot),
      corrections: prediction.corrections, snaps: prediction.snaps });
  } finally {
    if (pump) clearInterval(pump);
    a.close(); b.close(); link.close(); arena.stop(); server.close();
  }
}

if (process.argv.includes('--proxy')) {
  const link = await proxy(Number(process.env.UPSTREAM_PORT ?? 8080), Number(process.env.RTT_MS ?? 150),
    Number(process.env.PROXY_PORT ?? 18080), Number(process.env.STALL_MS ?? 0));
  console.log(`Loopback delay proxy listening on ${link.port}`);
  process.once('SIGTERM', link.close);
} else {
  for (const rtt of [40, 80, 150, 180, 300]) await duel(rtt, 0);
  await duel(150, 55);
}
