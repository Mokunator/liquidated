import {
  BIN_EVENT, BIN_INPUT, BIN_PING, BIN_PONG, BIN_SNAPSHOT, EVENT_BYTES, INPUT_BYTES, MAX_SNAPSHOT_BYTES,
  decodeEvent, decodeInput, decodePingTime, decodeServerTime, decodeSnapshot,
  encodeEvent, encodeInput, encodePing, encodePong, encodeSnapshot,
} from '../src/net/binary.ts';
import { SEATS, emptyEvent, emptyInput, emptySnapshot, type CombatEvent, type InputMsg } from '../src/net/protocol.ts';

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
  id: 0xffffffff, round: 0x87654321, attacker: 7, victim: 0, life: input.life, victimLife: 0xdeadbeef,
  seq: input.seq, continuation: true, weapon: 'rail', damage: 87.125, headshot: true, killed: true,
  ox: 1.25, oy: 2.5, oz: -3.75, tx: -478.875, ty: 61.25, tz: 300.125,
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
badFloat(eventBytes, decodeEvent, 24, Infinity);
badFloat(eventBytes, decodeEvent, 48, NaN);
const weapons = ['smg', 'rifle', 'm4', 'pistol', 'deagle', 'rail', 'g18', 'mpx', 'vulcan', 'knife'] as const;
for (const [index, weapon] of weapons.entries()) {
  const miss = encodeEvent({ ...emptyEvent(), weapon }, eventWriter);
  assert(miss === eventBytes && miss[3] === index, `wire index ${weapon}`);
  decodeEvent(miss, impact);
  assert(impact.weapon === weapon && impact.victim === -1 && !impact.killed && !impact.headshot && !impact.continuation, 'miss');
}

const snap = emptySnapshot();
Object.assign(snap, {
  t: serverTime, tick: 0xfffffffe, round: event.round, phase: 'live', phaseTime: 231.625, arena: 'apex',
  scoreEmerald: 65535, scoreCrimson: 1234, humans: 7, occupied: 8,
});
for (const f of snap.fighters) {
  const i = f.id;
  Object.assign(f, {
    active: true, connected: i !== 5, life: input.life + i, ack: input.seq + i, team: i % 2 ? 'crimson' : 'emerald',
    x: 103.1 + i, y: 2.75, z: -304.125, vx: -113.25, vy: 78.3, vz: i * 2.1, yaw: i * 0.4, pitch: -0.2,
    health: 87.125, armor: 13.5, alive: i !== 3, onGround: i % 2 === 0, crouching: i === 1,
    weapon: i === 1 ? 'knife' : i === 2 ? 'deagle' : 'vulcan', primary: 'vulcan', secondary: 'deagle',
    ads: 0.731, switchTimer: 0.014234, punchP: -0.001234, punchY: 0.002345, respawn: 3.125, spawnProtect: 0.421,
    height: 62.345, eye: 57.125, kills: 600 + i, deaths: 500 + i, headshots: 300 + i,
  });
  for (const [j, gun] of f.guns.entries()) {
    Object.assign(gun, {
      mag: j === 2 ? 0 : 7 + i, reserve: j === 0 ? 200 : 21, sprayIndex: i + j, refilled: (i + j) % 2 === 0,
      cooldown: 0.0001234 - j * 0.002, reload: 1.567891 + j * 0.07,
      lastFire: j === 2 ? -999 : snap.t / 1000 - 0.012345 - j * 0.5,
    });
  }
}
const storage = new ArrayBuffer(MAX_SNAPSHOT_BYTES);
const writer = new DataView(storage);
const full = encodeSnapshot(snap, writer);
assert(SEATS === 8 && full.length === MAX_SNAPSHOT_BYTES && full.length <= 1024, 'eight-seat size budget');
assert(full.buffer === storage && full[0] === BIN_SNAPSHOT && full[1] === 0xff, 'snapshot storage and active mask');
const result = emptySnapshot();
const seats = result.fighters.slice();
const gunRefs = seats.map(f => f.guns.slice());
assert(decodeSnapshot(offsetFrame(full), result) === result, 'reused snapshot');
for (const key of ['t', 'tick', 'round', 'phase', 'phaseTime', 'arena', 'scoreEmerald', 'scoreCrimson', 'humans', 'occupied'] as const) {
  assert(result[key] === snap[key], `snapshot ${key}`);
}
for (const f of snap.fighters) {
  const got = result.fighters[f.id]!;
  for (const key of ['id', 'active', 'connected', 'life', 'ack', 'team', 'alive', 'onGround', 'crouching', 'weapon',
    'primary', 'secondary', 'respawn', 'spawnProtect', 'kills', 'deaths', 'headshots'] as const) {
    assert(got[key] === f[key], `seat ${f.id} ${key}`);
  }
  for (const key of ['x', 'y', 'z', 'vx', 'vy', 'vz', 'yaw', 'pitch', 'health', 'armor', 'ads', 'switchTimer',
    'punchP', 'punchY', 'height', 'eye'] as const) {
    assert(got[key] === Math.fround(f[key]), `seat ${f.id} float32 ${key}`);
  }
  for (const [j, gun] of f.guns.entries()) {
    const state = got.guns[j]!;
    assert(state.mag === gun.mag && state.reserve === gun.reserve && state.sprayIndex === gun.sprayIndex
      && state.refilled === gun.refilled, `weapon state ${j}`);
    assert(state.cooldown === Math.fround(gun.cooldown) && state.reload === Math.fround(gun.reload), 'weapon timers');
    const expected = Math.max(snap.t / 1000 - 1, gun.lastFire);
    assert(Math.abs(state.lastFire - expected) < 0.000008, 'relative last fire capped at one second');
  }
}
checkFrame(full, decodeSnapshot);
badByte(full, decodeSnapshot, 1, 0x7f);
badByte(full, decodeSnapshot, 2, 0x0f);
badByte(full, decodeSnapshot, 2, 0xf0);
badByte(full, decodeSnapshot, 3, 9);
badByte(full, decodeSnapshot, 28 + 83, 10);
badFloat(full, decodeSnapshot, 8, NaN, true);
badFloat(full, decodeSnapshot, 28 + 8, Infinity);
badFloat(full, decodeSnapshot, 28 + 88, NaN);

// Reuse both ends as players leave, then rejoin the same slots with new lives.
for (const f of snap.fighters) f.active = f.id === 2 || f.id === 7;
snap.humans = snap.occupied = 2;
const sparse = encodeSnapshot(snap, writer);
assert(sparse.buffer === storage && sparse.length === 28 + 2 * 124 && sparse[1] === 0x84, 'only occupied seats');
rejects(() => decodeSnapshot(storage), 'unwritten capacity as payload');
decodeSnapshot(sparse, result);
assert(result.occupied === 2 && result.fighters.length === 8, 'sparse snapshot retains seat indexes');
for (const [i, f] of result.fighters.entries()) {
  assert(f === seats[i] && f.id === i && f.guns.every((g, j) => g === gunRefs[i]![j]), `reuse seat ${i}`);
  if (i === 2 || i === 7) assert(f.active && f.life === input.life + i, `active seat ${i}`);
  else assert(!f.active && !f.connected && !f.alive && f.ack === 0 && f.guns[0]!.reserve === 0, `cleared seat ${i}`);
}
const empty = encodeSnapshot(emptySnapshot());
assert(empty.length === 28 && decodeSnapshot(empty, result).fighters.every(f => !f.active), 'empty room');
for (const f of snap.fighters) {
  f.active = true;
  f.life++;
}
snap.humans = 7;
snap.occupied = 8;
assert(encodeSnapshot(snap, writer) === full, 'reused full packet view');
decodeSnapshot(storage, result);
assert(result.fighters[0] === seats[0] && seats[0]!.life === input.life + 1, 'rejoined seat generation');

console.log('LIQUIDATED v2 codec regression passed (bytes)', {
  input: command.byteLength, ping: ping.length, pong: pong.length, event: eventBytes.length,
  empty: empty.length, twoPlayers: sparse.length, eightPlayers: full.length,
});
