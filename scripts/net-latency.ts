import {
  BIN_EVENT, BIN_INPUT, BIN_PING, BIN_PONG, BIN_SNAPSHOT, EVENT_BYTES, FIGHTER_BYTES, INPUT_BYTES, MAX_SNAPSHOT_BYTES, SELF_BYTES,
  decodeEvent, decodeInput, decodePingTime, decodeServerTime, decodeSnapshot, encodeEvent, encodeInput, encodePing, encodePong, encodeSelf, encodeSnapshot, encodeWorld,
} from '../src/net/binary.ts';
import { SEATS, emptyEvent, emptyInput, emptySelf, emptySnapshot, type CombatEvent, type InputMsg } from '../src/net/protocol.ts';

function assert(condition: unknown, message: string): void {
  if (!condition) throw new Error(message);
}

function rejects(run: () => unknown, message: string): void {
  try {
    run();
  } catch (error) {
    if (error instanceof RangeError) return;
    throw error;
  }
  throw new Error(`Accepted ${message}`);
}

// A websocket frame can occupy an unaligned slice of a larger receive buffer.
function offsetFrame(bytes: Uint8Array): Uint8Array {
  const padded = new Uint8Array(bytes.length + 10);
  padded.set(bytes, 3);
  return padded.subarray(3, 3 + bytes.length);
}

type Decoder = (data: Uint8Array) => unknown;

function checkFrame(bytes: Uint8Array, decode: Decoder): void {
  const extra = new Uint8Array(bytes.length + 1);
  extra.set(bytes);
  rejects(() => decode(bytes.subarray(0, -1)), `short packet ${bytes[0]}`);
  rejects(() => decode(extra), `oversized packet ${bytes[0]}`);
  badByte(bytes, decode, 0, 0xff);
}

function badByte(bytes: Uint8Array, decode: Decoder, offset: number, value: number): void {
  const invalid = bytes.slice();
  invalid[offset] = value;
  rejects(() => decode(invalid), `packet ${bytes[0]} byte ${offset} = ${value}`);
}

function badFloat(bytes: Uint8Array, decode: Decoder, offset: number, value: number, double = false): void {
  const invalid = bytes.slice();
  const v = new DataView(invalid.buffer);
  if (double) v.setFloat64(offset, value, true);
  else v.setFloat32(offset, value, true);
  rejects(() => decode(invalid), `packet ${bytes[0]} float at ${offset} = ${value}`);
}

assert(BIN_INPUT === 1 && BIN_SNAPSHOT === 2 && BIN_PING === 3 && BIN_PONG === 4 && BIN_EVENT === 5, 'packet IDs');
const input: InputMsg = {
  seq: 0xf1234567, life: 0xabcdef12, interpolation: 67, mx: 0.5, mz: -1, yaw: 1.25, pitch: -0.2,
  fire: true, ads: false, jump: true, crouch: false, reload: false, walk: true, slot: 2,
};
const inputWriter = new DataView(new ArrayBuffer(INPUT_BYTES));
const command = encodeInput(input, inputWriter);
const inputBytes = new Uint8Array(command);
assert(INPUT_BYTES <= 24 && command === inputWriter.buffer && inputBytes[0] === BIN_INPUT, 'input storage');
assert(inputBytes[1] === 0x67 && inputBytes[4] === 0xf1 && inputBytes[19] === 37, 'little-endian input and flags');
const received = emptyInput();
assert(decodeInput(offsetFrame(inputBytes), received) === received, 'reused input');
assert(received.seq === input.seq && received.life === input.life && received.interpolation === 67, 'input generation');
assert(Math.abs(received.mx - input.mx) <= 0.5 / 127 && received.mz === -1, 'signed normalized axes');
assert(received.yaw === input.yaw && received.pitch === Math.fround(input.pitch), 'input look');
assert(received.fire && received.jump && received.walk && !received.ads && !received.crouch && !received.reload
  && received.slot === 2, 'input buttons');
checkFrame(inputBytes, decodeInput);
badFloat(inputBytes, decodeInput, 9, NaN);
badFloat(inputBytes, decodeInput, 13, Infinity);
badFloat(inputBytes, decodeInput, 9, -7);
badFloat(inputBytes, decodeInput, 13, 1.6);
badByte(inputBytes, decodeInput, 17, 128);
badByte(inputBytes, decodeInput, 18, 128);
badByte(inputBytes, decodeInput, 19, 64);
badByte(inputBytes, decodeInput, 20, 4);
badByte(inputBytes, decodeInput, 21, 39);
badByte(inputBytes, decodeInput, 21, 81);
rejects(() => encodeInput({ ...input, mx: 1.01 }), 'oversized axis');
rejects(() => encodeInput({ ...input, interpolation: 39 }), 'invalid interpolation');
rejects(() => encodeInput({ ...input, yaw: Infinity }), 'non-finite yaw');
for (const sign of [-1, 1]) {
  const interpolation = sign < 0 ? 40 : 80;
  const capped = decodeInput(encodeInput({ ...input, yaw: sign * 9, pitch: sign * 2, interpolation }));
  assert(capped.yaw === sign * 2 * Math.PI && capped.pitch === sign * Math.PI / 2
    && capped.interpolation === interpolation, 'look and interpolation limits');
}

const clientTime = 123456789.375;
const serverTime = 987654321.125;
const ping = new Uint8Array(encodePing(clientTime));
const pong = new Uint8Array(encodePong(decodePingTime(offsetFrame(ping)), serverTime));
assert(ping[0] === BIN_PING && ping.length === 9 && pong[0] === BIN_PONG && pong.length === 17, 'clock sizes');
assert(decodePingTime(pong) === clientTime && decodeServerTime(offsetFrame(pong)) === serverTime, 'float64 clocks');
checkFrame(ping, decodePingTime);
checkFrame(pong, decodePingTime);
checkFrame(pong, decodeServerTime);
rejects(() => decodeServerTime(ping), 'ping as pong');
badFloat(ping, decodePingTime, 1, NaN, true);
badFloat(pong, decodeServerTime, 9, Infinity, true);

const event: CombatEvent = {
  id: 0xffffffff, round: 0x8765, attacker: 11, victim: 0, life: 0xfffe, victimLife: 0xdead,
  continuation: true, weapon: 'rail', damage: 87.125, headshot: true, killed: true,
  ox: 1.25, oy: 2.5, oz: -3.75, tx: -1278.875, ty: 61.25, tz: 1300.125, medals: 0x3ff, multi: 3, streak: 12,
};
const eventWriter = new DataView(new ArrayBuffer(EVENT_BYTES));
const eventBytes = encodeEvent(event, eventWriter);
const impact = emptyEvent();
assert(eventBytes[0] === BIN_EVENT && eventBytes.length === EVENT_BYTES && eventBytes.buffer === eventWriter.buffer, 'event storage');
assert(decodeEvent(offsetFrame(eventBytes), impact) === impact, 'reused event');
for (const key of Object.keys(event) as (keyof CombatEvent)[]) assert(impact[key] === event[key], `impact ${key}`);
checkFrame(eventBytes, decodeEvent);
badByte(eventBytes, decodeEvent, 1, SEATS);
badByte(eventBytes, decodeEvent, 2, 254);
badByte(eventBytes, decodeEvent, 3, 128);
badByte(eventBytes, decodeEvent, 3, 15);
const weapons = ['smg', 'rifle', 'm4', 'pistol', 'deagle', 'rail', 'g18', 'mpx', 'vulcan', 'knife'] as const;
for (const [index, weapon] of weapons.entries()) {
  const miss = encodeEvent({ ...emptyEvent(), weapon, tx: 9000 }, eventWriter);
  assert(miss[3] === index, `wire index ${weapon}`);
  decodeEvent(miss, impact);
  assert(impact.weapon === weapon && impact.victim === -1 && !impact.killed && !impact.headshot && !impact.continuation, 'miss');
  assert(impact.tx > 2000, 'a tracer that leaves the map is cut short, never wrapped around');
}

const snap = emptySnapshot();
Object.assign(snap, {
  t: serverTime, tick: 0xfffffffe, round: event.round, phase: 'live', phaseTime: 231.625, arena: 'harbour', mode: 'ffa',
  scoreEmerald: 65535, scoreCrimson: 1234, humans: 7, occupied: SEATS, combat: true, overtime: true, powers: [0, 0.1, 12.25, 60, 0],
});
for (const f of snap.fighters) {
  const i = f.id;
  Object.assign(f, {
    active: true, connected: i !== 5, life: 60000 + i, team: i % 2 ? 'crimson' : 'emerald',
    x: 1203.1 + i, y: 232.03, z: -1204.125, vx: -413.25, vy: 678.3, vz: i * 2.1, yaw: i * 0.6 - 3, pitch: -0.2,
    health: 87.125, alive: i !== 3, onGround: i % 2 === 0, sliding: i === 4, speedy: i === 6, double: i === 7,
    weapon: i === 1 ? 'knife' : i === 2 ? 'deagle' : 'vulcan',
    ads: 0.731, respawn: i === 3 ? 1.12 : 0, spawnProtect: i === 3 ? 0 : 0.42, height: 62.3,
    kills: 60 + i, deaths: 50 + i, headshots: 30 + i, score: 9,
  });
}
const self = snap.self = emptySelf();
Object.assign(self, {
  slot: 9, life: 60009, ack: 0xfffffff0, x: 103.1, y: 2.75, z: -304.125, vx: -113.25, vy: 78.3, vz: 2.1, yaw: 4.4, pitch: -0.2,
  punchP: -0.001234, punchY: 0.002345, height: 62.345, eye: 57.125, ads: 0.731, switchTimer: 0.014234, health: 87.125, armor: 13.5,
  slide: 0.311, slideCool: 0.12, crouchHeld: 0.07, speedy: 4.3, double: 1.9, respawn: 3.125, spawnProtect: 0.421,
  alive: true, onGround: true, crouching: true, weapon: 'rail', primary: 'rail', secondary: null, stash: 'm4',
});
for (const [j, gun] of self.guns.entries()) {
  Object.assign(gun, {
    mag: j === 2 ? 0 : 7, reserve: j === 0 ? 200 : 21, sprayIndex: 3 + j, refilled: j === 1,
    cooldown: 0.0001234 - j * 0.002, reload: 1.567891 + j * 0.07,
    lastFire: j === 2 ? -999 : snap.t / 1000 - 0.012345 - j * 0.5,
  });
}
const storage = new ArrayBuffer(MAX_SNAPSHOT_BYTES);
const writer = new DataView(storage);
const full = encodeSnapshot(snap, writer);
assert(full.buffer === storage && full[0] === BIN_SNAPSHOT, 'snapshot storage');
assert(full.length === MAX_SNAPSHOT_BYTES && full.length <= 520, `a full room fits one small packet (${full.length})`);
const result = emptySnapshot();
const seats = result.fighters.slice();
assert(decodeSnapshot(offsetFrame(full), result) === result, 'reused snapshot');
for (const key of ['t', 'tick', 'round', 'phase', 'phaseTime', 'arena', 'mode', 'scoreEmerald', 'scoreCrimson', 'humans', 'occupied', 'combat', 'overtime'] as const) {
  assert(result[key] === snap[key], `snapshot ${key}`);
}
assert(JSON.stringify(result.powers) === '[0,0.25,12.25,60,0]', 'a power-up is never shown ready early');
const close = (a: number, b: number, tolerance: number, what: string) => assert(Math.abs(a - b) <= tolerance, `${what}: ${a} vs ${b}`);
for (const f of snap.fighters) {
  const got = result.fighters[f.id]!;
  for (const key of ['id', 'active', 'connected', 'life', 'team', 'alive', 'onGround', 'sliding', 'speedy', 'double', 'weapon',
    'kills', 'deaths', 'headshots', 'score'] as const) assert(got[key] === f[key], `seat ${f.id} ${key}`);
  for (const key of ['x', 'y', 'z'] as const) close(got[key], f[key], 1 / 32, `seat ${f.id} ${key}`);
  for (const key of ['vx', 'vy', 'vz'] as const) close(got[key], f[key], 1 / 8, `seat ${f.id} ${key}`);
  close(Math.cos(got.yaw - f.yaw), 1, 1e-6, 'yaw');
  close(got.pitch, f.pitch, 1e-4, 'pitch');
  close(got.height, f.height, 1 / 6, 'height');
  close(got.respawn, f.respawn, 0.011, 'respawn');
  close(got.spawnProtect, f.spawnProtect, 0.011, 'protection');
  assert(!('guns' in got) && !('ack' in got), 'no private state for other seats');
}
const mine = result.self!;
for (const key of ['slot', 'life', 'ack', 'alive', 'onGround', 'crouching', 'weapon', 'primary', 'secondary', 'stash', 'respawn', 'spawnProtect'] as const) {
  assert(mine[key] === self[key], `self ${key}`);
}
for (const key of ['x', 'y', 'z', 'vx', 'vy', 'vz', 'yaw', 'pitch', 'punchP', 'punchY', 'height', 'eye', 'ads', 'switchTimer', 'health',
  'armor', 'slide', 'slideCool', 'crouchHeld', 'speedy', 'double'] as const) assert(mine[key] === Math.fround(self[key]), `self float32 ${key}`);
for (const [j, gun] of self.guns.entries()) {
  const state = mine.guns[j]!;
  assert(state.mag === gun.mag && state.reserve === gun.reserve && state.sprayIndex === gun.sprayIndex
    && state.refilled === gun.refilled, `weapon state ${j}`);
  assert(state.cooldown === Math.fround(gun.cooldown) && state.reload === Math.fround(gun.reload), 'weapon timers');
  close(state.lastFire, Math.max(snap.t / 1000 - 1, gun.lastFire), 0.000008, 'relative last fire capped at one second');
}
checkFrame(full, decodeSnapshot);
badByte(full, decodeSnapshot, 1, 0xf0);
badByte(full, decodeSnapshot, 1, 0x0f);
badByte(full, decodeSnapshot, 2, 0x7f);
badByte(full, decodeSnapshot, 3, 0xff);
badByte(full, decodeSnapshot, 18, 9);
badByte(full, decodeSnapshot, 19, 13);
badByte(full, decodeSnapshot, 28, 0);
badByte(full, decodeSnapshot, 29, 9);
badByte(full, decodeSnapshot, 40 + 3, 10);
badFloat(full, decodeSnapshot, 8, NaN, true);
badFloat(full, decodeSnapshot, full.length - SELF_BYTES + 8, Infinity);

// One shared body, a different private tail for each recipient.
const shared = encodeWorld(snap, writer);
assert(shared === full.length - SELF_BYTES, 'shared part');
for (const slot of [0, 11]) {
  const copy = new Uint8Array(MAX_SNAPSHOT_BYTES);
  copy.set(new Uint8Array(storage, 0, shared));
  encodeSelf({ ...self, slot }, new DataView(copy.buffer), shared, snap.t / 1000);
  assert(decodeSnapshot(copy.subarray(0, shared + SELF_BYTES), result).self!.slot === slot, 'own slot');
}

// Reuse both ends as players leave, then rejoin the same slots with new lives.
for (const f of snap.fighters) f.active = f.id === 2 || f.id === 11;
snap.humans = snap.occupied = 2;
snap.self = null;
const sparse = encodeSnapshot(snap, writer);
assert(sparse.length === 40 + 2 * FIGHTER_BYTES && sparse[2] === 0x04 && sparse[3] === 0x08, 'only occupied seats');
decodeSnapshot(sparse, result);
assert(result.occupied === 2 && result.fighters.length === SEATS && result.self === null, 'sparse snapshot retains seat indexes');
for (const [i, f] of result.fighters.entries()) {
  assert(f === seats[i] && f.id === i, `reuse seat ${i}`);
  if (i === 2 || i === 11) assert(f.active && f.life === 60000 + i, `active seat ${i}`);
  else assert(!f.active && !f.connected && !f.alive && f.kills === 0, `cleared seat ${i}`);
}
const empty = encodeSnapshot(emptySnapshot());
assert(empty.length === 32 && decodeSnapshot(empty, result).fighters.every(f => !f.active), 'empty room');

const perHour = (bytes: number) => `${(bytes * 30 * 3600 / 1e6).toFixed(0)} MB`;
console.log('LIQUIDATED v3 codec regression passed (bytes)', {
  input: command.byteLength, ping: ping.length, pong: pong.length, event: eventBytes.length,
  empty: empty.length, twelvePlayers: full.length, perPlayerHour: perHour(full.length), before: perHour(1020),
});
