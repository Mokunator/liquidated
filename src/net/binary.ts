import type { WeaponId } from '../game/types.ts';
import {
  PHASES, SEATS, emptyEvent, emptyInput, emptySnapshot,
  type CombatEvent, type FighterSnap, type InputMsg, type SnapshotMsg,
} from './protocol.ts';

export const BIN_INPUT = 1;
export const BIN_SNAPSHOT = 2;
export const BIN_PING = 3;
export const BIN_PONG = 4;
export const BIN_EVENT = 5;

export const INPUT_BYTES = 22;
export const EVENT_BYTES = 52;
const PING_BYTES = 9;
const PONG_BYTES = 17;
const HEADER_BYTES = 28;
const GUN_BYTES = 12;
const FIGHTER_BYTES = 88 + 3 * GUN_BYTES;
export const MAX_SNAPSHOT_BYTES = HEADER_BYTES + SEATS * FIGHTER_BYTES;

// Wire order is independent of the buy menu.
const WEAPONS: readonly WeaponId[] = ['smg', 'rifle', 'm4', 'pistol', 'deagle', 'rail', 'g18', 'mpx', 'vulcan', 'knife'];
const ARENAS: readonly SnapshotMsg['arena'][] = ['mirage', 'apex'];
const YAW_LIMIT = 2 * Math.PI;
const PITCH_LIMIT = Math.PI / 2;
type Frame = ArrayBuffer | Uint8Array | DataView;

// Cache only reusable writers, never a stream of unique WebSocket messages.
const snapshotViews = Array.from({ length: SEATS + 1 }, () => new WeakMap<DataView, Uint8Array>());
const eventViews = new WeakMap<DataView, Uint8Array>();
const { guns: blankGuns, ...blankFighter } = emptySnapshot().fighters[0]!;

function frame(data: Frame, type: number, size?: number): DataView {
  if (size !== undefined && data.byteLength !== size) throw new RangeError('Invalid packet size');
  const v = data instanceof DataView ? data
    : data instanceof Uint8Array ? new DataView(data.buffer, data.byteOffset, data.byteLength) : new DataView(data);
  if (v.getUint8(0) !== type) throw new RangeError('Invalid packet type');
  return v;
}

function outputBuffer(v: DataView, size: number): ArrayBuffer {
  const buffer = v.buffer;
  if (!(buffer instanceof ArrayBuffer) || v.byteOffset || v.byteLength !== buffer.byteLength || v.byteLength < size) {
    throw new RangeError('Invalid packet buffer');
  }
  return buffer;
}

function packetBytes(v: DataView, size: number, cache?: WeakMap<DataView, Uint8Array>): Uint8Array {
  let bytes = cache?.get(v);
  if (!bytes) {
    bytes = new Uint8Array(outputBuffer(v, size), 0, size);
    cache?.set(v, bytes);
  }
  return bytes;
}

function uint(value: number, max = 0xffffffff): number {
  if (!Number.isInteger(value) || value < 0 || value > max) throw new RangeError('Invalid unsigned field');
  return value;
}

function finite(value: number): number {
  if (!Number.isFinite(value)) throw new RangeError('Non-finite field');
  return value;
}

function writeFloat(v: DataView, offset: number, value: number): void {
  v.setFloat32(offset, finite(Math.fround(value)), true);
}

function readFloat(v: DataView, offset: number): number {
  return finite(v.getFloat32(offset, true));
}

function cap(value: number, limit: number): number {
  return Math.max(-limit, Math.min(limit, finite(value)));
}

function readAngle(v: DataView, offset: number, limit: number): number {
  const value = v.getFloat32(offset, true);
  // Both angle limits round slightly outwards in float32.
  if (Math.abs(value) > Math.fround(limit)) throw new RangeError('Invalid look angle');
  return cap(value, limit);
}

function weaponIndex(id: WeaponId): number {
  return uint(WEAPONS.indexOf(id), 15);
}

function weaponAt(index: number): WeaponId {
  const weapon = WEAPONS[index];
  if (!weapon) throw new RangeError('Invalid weapon');
  return weapon;
}

function interpolation(ms: number): number {
  if (!Number.isFinite(ms) || ms < 40 || ms > 80) throw new RangeError('Invalid interpolation');
  return Math.round(ms);
}

function axis(value: number): number {
  if (!Number.isFinite(value) || Math.abs(value) > 1) throw new RangeError('Invalid movement axis');
  return Math.round(value * 127);
}

export function encodeInput(input: InputMsg, out?: DataView): ArrayBuffer {
  const v = out ?? new DataView(new ArrayBuffer(INPUT_BYTES));
  const buffer = outputBuffer(v, INPUT_BYTES);
  if (buffer.byteLength !== INPUT_BYTES) throw new RangeError('Invalid input buffer size');
  v.setUint8(0, BIN_INPUT);
  v.setUint32(1, uint(input.seq), true);
  v.setUint32(5, uint(input.life), true);
  v.setFloat32(9, cap(input.yaw, YAW_LIMIT), true);
  v.setFloat32(13, cap(input.pitch, PITCH_LIMIT), true);
  v.setInt8(17, axis(input.mx));
  v.setInt8(18, axis(input.mz));
  v.setUint8(19, (input.fire ? 1 : 0) | (input.ads ? 2 : 0) | (input.jump ? 4 : 0)
    | (input.crouch ? 8 : 0) | (input.reload ? 16 : 0) | (input.walk ? 32 : 0));
  v.setUint8(20, uint(input.slot, 3));
  v.setUint8(21, interpolation(input.interpolation));
  return buffer;
}

export function decodeInput(data: Frame, out?: InputMsg): InputMsg {
  const v = frame(data, BIN_INPUT, INPUT_BYTES);
  const yaw = readAngle(v, 9, YAW_LIMIT);
  const pitch = readAngle(v, 13, PITCH_LIMIT);
  const mx = v.getInt8(17);
  const mz = v.getInt8(18);
  const flags = v.getUint8(19);
  const slot = v.getUint8(20);
  const ms = interpolation(v.getUint8(21));
  if (mx === -128 || mz === -128 || (flags & 0xc0) || slot > 3) throw new RangeError('Invalid input');

  // Validate before touching a live player's reusable command.
  out ??= emptyInput();
  out.seq = v.getUint32(1, true);
  out.life = v.getUint32(5, true);
  out.yaw = yaw;
  out.pitch = pitch;
  out.mx = mx / 127;
  out.mz = mz / 127;
  out.fire = (flags & 1) !== 0;
  out.ads = (flags & 2) !== 0;
  out.jump = (flags & 4) !== 0;
  out.crouch = (flags & 8) !== 0;
  out.reload = (flags & 16) !== 0;
  out.walk = (flags & 32) !== 0;
  out.slot = slot as InputMsg['slot'];
  out.interpolation = ms;
  return out;
}

export function encodePing(clientTime: number): ArrayBuffer {
  const buffer = new ArrayBuffer(PING_BYTES);
  const v = new DataView(buffer);
  v.setUint8(0, BIN_PING);
  v.setFloat64(1, finite(clientTime), true);
  return buffer;
}

export function encodePong(clientTime: number, serverTime: number): ArrayBuffer {
  const buffer = new ArrayBuffer(PONG_BYTES);
  const v = new DataView(buffer);
  v.setUint8(0, BIN_PONG);
  v.setFloat64(1, finite(clientTime), true);
  v.setFloat64(9, finite(serverTime), true);
  return buffer;
}

function pong(data: Frame): DataView {
  const v = frame(data, BIN_PONG, PONG_BYTES);
  finite(v.getFloat64(1, true));
  finite(v.getFloat64(9, true));
  return v;
}

export function decodePingTime(data: Frame): number {
  if (data.byteLength === PONG_BYTES) return pong(data).getFloat64(1, true);
  return finite(frame(data, BIN_PING, PING_BYTES).getFloat64(1, true));
}

export function decodeServerTime(data: Frame): number {
  return pong(data).getFloat64(9, true);
}

export function encodeSnapshot(snap: SnapshotMsg, out?: DataView): Uint8Array {
  if (snap.fighters.length !== SEATS) throw new RangeError('Invalid seat count');
  let mask = 0;
  let occupied = 0;
  for (let i = 0; i < SEATS; i++) {
    if (!snap.fighters[i]!.active) continue;
    mask |= 1 << i;
    occupied++;
  }
  const size = HEADER_BYTES + occupied * FIGHTER_BYTES;
  const v = out ?? new DataView(new ArrayBuffer(size));
  const bytes = packetBytes(v, size, out ? snapshotViews[occupied] : undefined);
  const arena = uint(ARENAS.indexOf(snap.arena), 15);
  const phase = uint(PHASES.indexOf(snap.phase), 15);
  v.setUint8(0, BIN_SNAPSHOT);
  v.setUint8(1, mask);
  v.setUint8(2, (arena << 4) | phase);
  v.setUint8(3, uint(snap.humans, occupied));
  v.setUint32(4, uint(snap.tick), true);
  v.setFloat64(8, finite(snap.t), true);
  v.setUint32(16, uint(snap.round), true);
  writeFloat(v, 20, snap.phaseTime);
  v.setUint16(24, uint(snap.scoreEmerald, 0xffff), true);
  v.setUint16(26, uint(snap.scoreCrimson, 0xffff), true);
  const now = snap.t / 1000;
  let offset = HEADER_BYTES;
  for (let i = 0; i < SEATS; i++) {
    if (!(mask & (1 << i))) continue;
    writeFighter(v, offset, snap.fighters[i]!, now);
    offset += FIGHTER_BYTES;
  }
  return bytes;
}

export function decodeSnapshot(data: Frame, out?: SnapshotMsg): SnapshotMsg {
  if (data.byteLength < HEADER_BYTES || data.byteLength > MAX_SNAPSHOT_BYTES) throw new RangeError('Invalid snapshot size');
  const v = frame(data, BIN_SNAPSHOT);
  const mask = v.getUint8(1);
  let occupied = 0;
  for (let bits = mask; bits; bits &= bits - 1) occupied++;
  if (data.byteLength !== HEADER_BYTES + occupied * FIGHTER_BYTES) throw new RangeError('Invalid occupancy mask');
  const mode = v.getUint8(2);
  const arena = ARENAS[mode >> 4];
  const phase = PHASES[mode & 15];
  const humans = uint(v.getUint8(3), occupied);
  if (!arena || !phase) throw new RangeError('Invalid room mode');
  out ??= emptySnapshot();
  out.arena = arena;
  out.phase = phase;
  out.humans = humans;
  out.occupied = occupied;
  out.tick = v.getUint32(4, true);
  out.t = finite(v.getFloat64(8, true));
  out.round = v.getUint32(16, true);
  out.phaseTime = readFloat(v, 20);
  out.scoreEmerald = v.getUint16(24, true);
  out.scoreCrimson = v.getUint16(26, true);
  const now = out.t / 1000;
  let offset = HEADER_BYTES;
  for (let i = 0; i < SEATS; i++) {
    const f = out.fighters[i]!;
    if (mask & (1 << i)) {
      readFighter(v, offset, f, now);
      offset += FIGHTER_BYTES;
    } else if (f.active) {
      // Clear departing seats without replacing any object held by prediction.
      Object.assign(f, blankFighter);
      for (let j = 0; j < 3; j++) Object.assign(f.guns[j]!, blankGuns[j]!);
    }
    f.id = i;
  }
  return out;
}

function timerMs(seconds: number): number {
  return uint(Math.round(Math.max(0, finite(seconds)) * 1000), 0xffff);
}

function writeFighter(v: DataView, o: number, f: FighterSnap, now: number): void {
  v.setUint32(o, uint(f.life), true);
  v.setUint32(o + 4, uint(f.ack), true);
  writeFloat(v, o + 8, f.x);
  writeFloat(v, o + 12, f.y);
  writeFloat(v, o + 16, f.z);
  writeFloat(v, o + 20, f.vx);
  writeFloat(v, o + 24, f.vy);
  writeFloat(v, o + 28, f.vz);
  v.setFloat32(o + 32, cap(f.yaw, YAW_LIMIT), true);
  v.setFloat32(o + 36, cap(f.pitch, PITCH_LIMIT), true);
  writeFloat(v, o + 40, f.punchP);
  writeFloat(v, o + 44, f.punchY);
  writeFloat(v, o + 48, f.height);
  writeFloat(v, o + 52, f.eye);
  writeFloat(v, o + 56, f.ads);
  writeFloat(v, o + 60, f.switchTimer);
  writeFloat(v, o + 64, f.health);
  writeFloat(v, o + 68, f.armor);
  v.setUint16(o + 72, uint(f.kills, 0xffff), true);
  v.setUint16(o + 74, uint(f.deaths, 0xffff), true);
  v.setUint16(o + 76, uint(f.headshots, 0xffff), true);
  v.setUint16(o + 78, timerMs(f.respawn), true);
  v.setUint16(o + 80, timerMs(f.spawnProtect), true);
  let flags = (f.alive ? 1 : 0) | (f.onGround ? 2 : 0) | (f.crouching ? 4 : 0)
    | (f.connected ? 8 : 0) | (f.team === 'crimson' ? 16 : 0);
  v.setUint8(o + 83, weaponIndex(f.weapon));
  v.setUint8(o + 84, weaponIndex(f.primary) | (weaponIndex(f.secondary) << 4));

  // Primary, secondary, knife. Group the spray bytes to align all float32 timers.
  for (let j = 0; j < 3; j++) {
    const gun = f.guns[j]!;
    if (gun.refilled) flags |= 32 << j;
    v.setUint8(o + 85 + j, uint(gun.sprayIndex, 255));
    const p = o + 88 + GUN_BYTES * j;
    writeFloat(v, p, gun.cooldown);
    writeFloat(v, p + 4, gun.reload);
    const age = Math.min(1, Math.max(0, now - finite(gun.lastFire)));
    v.setUint16(p + 8, Math.round(age * 0xffff), true);
    v.setUint8(p + 10, uint(gun.mag, 255));
    v.setUint8(p + 11, uint(gun.reserve, 255));
  }
  v.setUint8(o + 82, flags);
}

function readFighter(v: DataView, o: number, f: FighterSnap, now: number): void {
  f.active = true;
  f.life = v.getUint32(o, true);
  f.ack = v.getUint32(o + 4, true);
  f.x = readFloat(v, o + 8);
  f.y = readFloat(v, o + 12);
  f.z = readFloat(v, o + 16);
  f.vx = readFloat(v, o + 20);
  f.vy = readFloat(v, o + 24);
  f.vz = readFloat(v, o + 28);
  f.yaw = readAngle(v, o + 32, YAW_LIMIT);
  f.pitch = readAngle(v, o + 36, PITCH_LIMIT);
  f.punchP = readFloat(v, o + 40);
  f.punchY = readFloat(v, o + 44);
  f.height = readFloat(v, o + 48);
  f.eye = readFloat(v, o + 52);
  f.ads = readFloat(v, o + 56);
  f.switchTimer = readFloat(v, o + 60);
  f.health = readFloat(v, o + 64);
  f.armor = readFloat(v, o + 68);
  f.kills = v.getUint16(o + 72, true);
  f.deaths = v.getUint16(o + 74, true);
  f.headshots = v.getUint16(o + 76, true);
  f.respawn = v.getUint16(o + 78, true) / 1000;
  f.spawnProtect = v.getUint16(o + 80, true) / 1000;
  const flags = v.getUint8(o + 82);
  f.alive = (flags & 1) !== 0;
  f.onGround = (flags & 2) !== 0;
  f.crouching = (flags & 4) !== 0;
  f.connected = (flags & 8) !== 0;
  f.team = (flags & 16) ? 'crimson' : 'emerald';
  f.weapon = weaponAt(v.getUint8(o + 83));
  const loadout = v.getUint8(o + 84);
  f.primary = weaponAt(loadout & 15);
  f.secondary = weaponAt(loadout >> 4);
  for (let j = 0; j < 3; j++) {
    const gun = f.guns[j]!;
    gun.refilled = (flags & (32 << j)) !== 0;
    gun.sprayIndex = v.getUint8(o + 85 + j);
    const p = o + 88 + GUN_BYTES * j;
    gun.cooldown = readFloat(v, p);
    gun.reload = readFloat(v, p + 4);
    gun.lastFire = now - v.getUint16(p + 8, true) / 0xffff;
    gun.mag = v.getUint8(p + 10);
    gun.reserve = v.getUint8(p + 11);
  }
}

export function encodeEvent(event: CombatEvent, out?: DataView): Uint8Array {
  const v = out ?? new DataView(new ArrayBuffer(EVENT_BYTES));
  const bytes = packetBytes(v, EVENT_BYTES, out ? eventViews : undefined);
  v.setUint8(0, BIN_EVENT);
  v.setUint8(1, uint(event.attacker, SEATS - 1));
  v.setInt8(2, event.victim === -1 ? -1 : uint(event.victim, SEATS - 1));
  v.setUint8(3, weaponIndex(event.weapon) | (event.headshot ? 16 : 0)
    | (event.killed ? 32 : 0) | (event.continuation ? 64 : 0));
  v.setUint32(4, uint(event.id), true);
  v.setUint32(8, uint(event.round), true);
  v.setUint32(12, uint(event.life), true);
  v.setUint32(16, uint(event.victimLife), true);
  v.setUint32(20, uint(event.seq), true);
  writeFloat(v, 24, event.ox);
  writeFloat(v, 28, event.oy);
  writeFloat(v, 32, event.oz);
  writeFloat(v, 36, event.tx);
  writeFloat(v, 40, event.ty);
  writeFloat(v, 44, event.tz);
  writeFloat(v, 48, event.damage);
  return bytes;
}

export function decodeEvent(data: Frame, out?: CombatEvent): CombatEvent {
  const v = frame(data, BIN_EVENT, EVENT_BYTES);
  const attacker = v.getUint8(1);
  const victim = v.getInt8(2);
  const flags = v.getUint8(3);
  if (attacker >= SEATS || victim < -1 || victim >= SEATS || (flags & 128)) throw new RangeError('Invalid combat event');
  const weapon = weaponAt(flags & 15);
  out ??= emptyEvent();
  out.attacker = attacker;
  out.victim = victim;
  out.weapon = weapon;
  out.headshot = (flags & 16) !== 0;
  out.killed = (flags & 32) !== 0;
  out.continuation = (flags & 64) !== 0;
  out.id = v.getUint32(4, true);
  out.round = v.getUint32(8, true);
  out.life = v.getUint32(12, true);
  out.victimLife = v.getUint32(16, true);
  out.seq = v.getUint32(20, true);
  out.ox = readFloat(v, 24);
  out.oy = readFloat(v, 28);
  out.oz = readFloat(v, 32);
  out.tx = readFloat(v, 36);
  out.ty = readFloat(v, 40);
  out.tz = readFloat(v, 44);
  out.damage = readFloat(v, 48);
  return out;
}
