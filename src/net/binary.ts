import { ARENA_IDS } from '../game/maps/map.ts';
import { MODE_IDS } from '../game/modes.ts';
import type { WeaponId } from '../game/types.ts';
import {
  MAX_POWERS, PHASES, SEATS, emptyEvent, emptyFighter, emptyInput, emptySelf, emptySnapshot,
  type CombatEvent, type FighterSnap, type InputMsg, type SelfSnap, type SnapshotMsg,
} from './protocol.ts';

export const BIN_INPUT = 1;
export const BIN_SNAPSHOT = 2;
export const BIN_PING = 3;
export const BIN_PONG = 4;
export const BIN_EVENT = 5;

export const INPUT_BYTES = 22;
export const EVENT_BYTES = 32;
const PING_BYTES = 9;
const PONG_BYTES = 17;
const HEADER_BYTES = 32;
export const FIGHTER_BYTES = 28;
const GUN_BYTES = 12;
const GUNS_AT = 104;
export const SELF_BYTES = GUNS_AT + 3 * GUN_BYTES;
export const MAX_SNAPSHOT_BYTES = HEADER_BYTES + MAX_POWERS + SEATS * FIGHTER_BYTES + SELF_BYTES;

// Wire order is independent of the buy menu.
const WEAPONS: readonly WeaponId[] = ['smg', 'rifle', 'm4', 'pistol', 'deagle', 'rail', 'g18', 'mpx', 'vulcan', 'knife'];
const NO_WEAPON = 15;
const YAW_LIMIT = 2 * Math.PI;
const PITCH_LIMIT = Math.PI / 2;
/** Positions to 1.5 mm and speeds to a quarter unit, over more than the largest map. */
const PLACE = 16, PACE = 4, DAMAGE = 32, HEIGHT = 3, TIMER_MS = 20, POWER_STEPS = 4;
type Frame = ArrayBuffer | Uint8Array | DataView;

const blankFighter = emptyFighter(undefined, 0);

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

function short(v: DataView, offset: number, value: number, scale: number): void {
  v.setInt16(offset, Math.max(-32767, Math.min(32767, Math.round(finite(value) * scale))), true);
}

function byte(v: DataView, offset: number, value: number): void {
  v.setUint8(offset, Math.max(0, Math.min(255, Math.round(finite(value)))));
}

function timerMs(seconds: number): number {
  return Math.min(0xffff, Math.round(Math.max(0, finite(seconds)) * 1000));
}

const padded = (n: number): number => (n + 3) & ~3;

/** The part of a snapshot that is identical for everybody in the room. Encoded
 * once per broadcast, then copied in front of each recipient's own state. */
export function encodeWorld(snap: SnapshotMsg, v: DataView, withSelf = true): number {
  if (snap.fighters.length !== SEATS) throw new RangeError('Invalid seat count');
  const powers = uint(snap.powers.length, MAX_POWERS);
  let mask = 0, occupied = 0;
  for (let i = 0; i < SEATS; i++) if (snap.fighters[i]!.active) { mask |= 1 << i; occupied++; }
  const size = HEADER_BYTES + padded(powers) + occupied * FIGHTER_BYTES;
  outputBuffer(v, size);
  v.setUint8(0, BIN_SNAPSHOT);
  v.setUint8(1, uint(ARENA_IDS.indexOf(snap.arena), 15) << 4 | uint(PHASES.indexOf(snap.phase), 15));
  v.setUint16(2, mask, true);
  v.setUint32(4, uint(snap.tick), true);
  v.setFloat64(8, finite(snap.t), true);
  v.setUint16(16, uint(snap.round, 0xffff), true);
  v.setUint8(18, uint(MODE_IDS.indexOf(snap.mode), 15));
  v.setUint8(19, uint(snap.humans, occupied));
  writeFloat(v, 20, snap.phaseTime);
  v.setUint16(24, uint(snap.scoreEmerald, 0xffff), true);
  v.setUint16(26, uint(snap.scoreCrimson, 0xffff), true);
  v.setUint8(28, (snap.combat ? 1 : 0) | (snap.overtime ? 2 : 0) | (withSelf ? 4 : 0));
  v.setUint8(29, powers);
  v.setUint16(30, 0, true);
  let offset = HEADER_BYTES;
  v.setUint32(offset, 0, true);
  if (powers > 4) v.setUint32(offset + 4, 0, true);
  for (let i = 0; i < powers; i++) {
    const wait = finite(snap.powers[i]!);
    v.setUint8(offset + i, wait <= 0 ? 0 : Math.min(255, Math.ceil(wait * POWER_STEPS)));
  }
  offset += padded(powers);
  for (let i = 0; i < SEATS; i++) {
    if (!(mask & (1 << i))) continue;
    writeFighter(v, offset, snap.fighters[i]!);
    offset += FIGHTER_BYTES;
  }
  return size;
}

export function encodeSnapshot(snap: SnapshotMsg, out?: DataView): Uint8Array {
  const v = out ?? new DataView(new ArrayBuffer(MAX_SNAPSHOT_BYTES));
  let size = encodeWorld(snap, v, !!snap.self);
  if (snap.self) {
    encodeSelf(snap.self, v, size, snap.t / 1000);
    size += SELF_BYTES;
  }
  return new Uint8Array(v.buffer as ArrayBuffer, 0, size);
}

export function decodeSnapshot(data: Frame, out?: SnapshotMsg): SnapshotMsg {
  if (data.byteLength < HEADER_BYTES || data.byteLength > MAX_SNAPSHOT_BYTES) throw new RangeError('Invalid snapshot size');
  const v = frame(data, BIN_SNAPSHOT);
  const mask = v.getUint16(2, true);
  if (mask >> SEATS) throw new RangeError('Invalid occupancy mask');
  let occupied = 0;
  for (let bits = mask; bits; bits &= bits - 1) occupied++;
  const flags = v.getUint8(28), powers = uint(v.getUint8(29), MAX_POWERS);
  const fightersAt = HEADER_BYTES + padded(powers), selfAt = fightersAt + occupied * FIGHTER_BYTES;
  if (data.byteLength !== selfAt + (flags & 4 ? SELF_BYTES : 0)) throw new RangeError('Invalid snapshot layout');
  const arena = ARENA_IDS[v.getUint8(1) >> 4], phase = PHASES[v.getUint8(1) & 15], mode = MODE_IDS[v.getUint8(18)];
  const humans = uint(v.getUint8(19), occupied);
  if (!arena || !phase || !mode || flags & ~7) throw new RangeError('Invalid room mode');
  out ??= emptySnapshot();
  out.arena = arena;
  out.phase = phase;
  out.mode = mode;
  out.humans = humans;
  out.occupied = occupied;
  out.combat = (flags & 1) !== 0;
  out.overtime = (flags & 2) !== 0;
  out.tick = v.getUint32(4, true);
  out.t = finite(v.getFloat64(8, true));
  out.round = v.getUint16(16, true);
  out.phaseTime = readFloat(v, 20);
  out.scoreEmerald = v.getUint16(24, true);
  out.scoreCrimson = v.getUint16(26, true);
  out.powers.length = powers;
  for (let i = 0; i < powers; i++) out.powers[i] = v.getUint8(HEADER_BYTES + i) / POWER_STEPS;
  let offset = fightersAt;
  for (let i = 0; i < SEATS; i++) {
    const f = out.fighters[i]!;
    if (mask & (1 << i)) {
      readFighter(v, offset, f);
      offset += FIGHTER_BYTES;
    } else if (f.active) Object.assign(f, blankFighter); // never replace an object the renderer holds
    f.id = i;
  }
  if (flags & 4) decodeSelf(v, selfAt, out.self ??= emptySelf(), out.t / 1000);
  else out.self = null;
  return out;
}

function writeFighter(v: DataView, o: number, f: FighterSnap): void {
  v.setUint16(o, uint(f.life, 0xffff), true);
  v.setUint8(o + 2, (f.alive ? 1 : 0) | (f.onGround ? 2 : 0) | (f.connected ? 4 : 0) | (f.team === 'crimson' ? 8 : 0)
    | (f.sliding ? 16 : 0) | (f.speedy ? 32 : 0) | (f.double ? 64 : 0));
  v.setUint8(o + 3, weaponIndex(f.weapon));
  short(v, o + 4, f.x, PLACE); short(v, o + 6, f.y, PLACE); short(v, o + 8, f.z, PLACE);
  short(v, o + 10, f.vx, PACE); short(v, o + 12, f.vy, PACE); short(v, o + 14, f.vz, PACE);
  const turn = finite(f.yaw) / YAW_LIMIT;
  v.setUint16(o + 16, Math.round((turn - Math.floor(turn)) * 0x10000) & 0xffff, true);
  v.setInt16(o + 18, Math.round(cap(f.pitch, PITCH_LIMIT) / PITCH_LIMIT * 32767), true);
  byte(v, o + 20, f.height * HEIGHT);
  byte(v, o + 21, f.ads * 255);
  byte(v, o + 22, Math.ceil(f.health));
  byte(v, o + 23, (f.alive ? f.spawnProtect : f.respawn) * 1000 / TIMER_MS);
  byte(v, o + 24, f.kills); byte(v, o + 25, f.deaths); byte(v, o + 26, f.headshots); byte(v, o + 27, f.score);
}

function readFighter(v: DataView, o: number, f: FighterSnap): void {
  f.active = true;
  f.life = v.getUint16(o, true);
  const flags = v.getUint8(o + 2);
  if (flags & 128) throw new RangeError('Invalid fighter');
  f.alive = (flags & 1) !== 0;
  f.onGround = (flags & 2) !== 0;
  f.connected = (flags & 4) !== 0;
  f.team = flags & 8 ? 'crimson' : 'emerald';
  f.sliding = (flags & 16) !== 0;
  f.speedy = (flags & 32) !== 0;
  f.double = (flags & 64) !== 0;
  f.weapon = weaponAt(v.getUint8(o + 3));
  f.x = v.getInt16(o + 4, true) / PLACE; f.y = v.getInt16(o + 6, true) / PLACE; f.z = v.getInt16(o + 8, true) / PLACE;
  f.vx = v.getInt16(o + 10, true) / PACE; f.vy = v.getInt16(o + 12, true) / PACE; f.vz = v.getInt16(o + 14, true) / PACE;
  f.yaw = v.getUint16(o + 16, true) / 0x10000 * YAW_LIMIT;
  f.pitch = v.getInt16(o + 18, true) / 32767 * PITCH_LIMIT;
  f.height = v.getUint8(o + 20) / HEIGHT;
  f.ads = v.getUint8(o + 21) / 255;
  f.health = v.getUint8(o + 22);
  const timer = v.getUint8(o + 23) * TIMER_MS / 1000;
  f.spawnProtect = f.alive ? timer : 0;
  f.respawn = f.alive ? 0 : timer;
  f.kills = v.getUint8(o + 24); f.deaths = v.getUint8(o + 25);
  f.headshots = v.getUint8(o + 26); f.score = v.getUint8(o + 27);
}

const slotIndex = (id: WeaponId | null): number => id ? weaponIndex(id) : NO_WEAPON;
const slotAt = (index: number): WeaponId | null => index === NO_WEAPON ? null : weaponAt(index);

export function encodeSelf(s: SelfSnap, v: DataView, o: number, now: number): void {
  v.setUint16(o, uint(s.life, 0xffff), true);
  v.setUint8(o + 2, uint(s.slot, SEATS - 1));
  let flags = (s.alive ? 1 : 0) | (s.onGround ? 2 : 0) | (s.crouching ? 4 : 0);
  v.setUint32(o + 4, uint(s.ack), true);
  writeFloat(v, o + 8, s.x); writeFloat(v, o + 12, s.y); writeFloat(v, o + 16, s.z);
  writeFloat(v, o + 20, s.vx); writeFloat(v, o + 24, s.vy); writeFloat(v, o + 28, s.vz);
  writeFloat(v, o + 32, s.punchP); writeFloat(v, o + 36, s.punchY);
  writeFloat(v, o + 40, s.height); writeFloat(v, o + 44, s.eye);
  writeFloat(v, o + 48, s.ads); writeFloat(v, o + 52, s.switchTimer);
  writeFloat(v, o + 56, s.health); writeFloat(v, o + 60, s.armor);
  writeFloat(v, o + 64, s.slide); writeFloat(v, o + 68, s.slideCool); writeFloat(v, o + 72, s.crouchHeld);
  writeFloat(v, o + 76, s.speedy); writeFloat(v, o + 80, s.double);
  v.setFloat32(o + 84, cap(s.yaw, YAW_LIMIT), true);
  v.setFloat32(o + 88, cap(s.pitch, PITCH_LIMIT), true);
  v.setUint16(o + 92, timerMs(s.respawn), true);
  v.setUint16(o + 94, timerMs(s.spawnProtect), true);
  v.setUint8(o + 96, weaponIndex(s.weapon));
  v.setUint8(o + 97, slotIndex(s.primary) | slotIndex(s.secondary) << 4);
  v.setUint8(o + 98, slotIndex(s.stash));
  v.setUint16(o + 102, 0, true);
  // Primary, secondary, knife. Group the spray bytes to align all float32 timers.
  for (let j = 0; j < 3; j++) {
    const gun = s.guns[j]!, p = o + GUNS_AT + GUN_BYTES * j;
    if (gun.refilled) flags |= 8 << j;
    v.setUint8(o + 99 + j, uint(gun.sprayIndex, 255));
    writeFloat(v, p, gun.cooldown);
    writeFloat(v, p + 4, gun.reload);
    const age = Math.min(1, Math.max(0, now - finite(gun.lastFire)));
    v.setUint16(p + 8, Math.round(age * 0xffff), true);
    v.setUint8(p + 10, uint(gun.mag, 255));
    v.setUint8(p + 11, uint(gun.reserve, 255));
  }
  v.setUint8(o + 3, flags);
}

function decodeSelf(v: DataView, o: number, s: SelfSnap, now: number): void {
  s.life = v.getUint16(o, true);
  s.slot = uint(v.getUint8(o + 2), SEATS - 1);
  const flags = v.getUint8(o + 3);
  s.alive = (flags & 1) !== 0;
  s.onGround = (flags & 2) !== 0;
  s.crouching = (flags & 4) !== 0;
  s.ack = v.getUint32(o + 4, true);
  s.x = readFloat(v, o + 8); s.y = readFloat(v, o + 12); s.z = readFloat(v, o + 16);
  s.vx = readFloat(v, o + 20); s.vy = readFloat(v, o + 24); s.vz = readFloat(v, o + 28);
  s.punchP = readFloat(v, o + 32); s.punchY = readFloat(v, o + 36);
  s.height = readFloat(v, o + 40); s.eye = readFloat(v, o + 44);
  s.ads = readFloat(v, o + 48); s.switchTimer = readFloat(v, o + 52);
  s.health = readFloat(v, o + 56); s.armor = readFloat(v, o + 60);
  s.slide = readFloat(v, o + 64); s.slideCool = readFloat(v, o + 68); s.crouchHeld = readFloat(v, o + 72);
  s.speedy = readFloat(v, o + 76); s.double = readFloat(v, o + 80);
  s.yaw = readAngle(v, o + 84, YAW_LIMIT);
  s.pitch = readAngle(v, o + 88, PITCH_LIMIT);
  s.respawn = v.getUint16(o + 92, true) / 1000;
  s.spawnProtect = v.getUint16(o + 94, true) / 1000;
  s.weapon = weaponAt(v.getUint8(o + 96));
  s.primary = slotAt(v.getUint8(o + 97) & 15);
  s.secondary = slotAt(v.getUint8(o + 97) >> 4);
  s.stash = slotAt(v.getUint8(o + 98));
  for (let j = 0; j < 3; j++) {
    const gun = s.guns[j]!, p = o + GUNS_AT + GUN_BYTES * j;
    gun.refilled = (flags & (8 << j)) !== 0;
    gun.sprayIndex = v.getUint8(o + 99 + j);
    gun.cooldown = readFloat(v, p);
    gun.reload = readFloat(v, p + 4);
    gun.lastFire = now - v.getUint16(p + 8, true) / 0xffff;
    gun.mag = v.getUint8(p + 10);
    gun.reserve = v.getUint8(p + 11);
  }
}

export function encodeEvent(event: CombatEvent, out?: DataView): Uint8Array {
  const v = out ?? new DataView(new ArrayBuffer(EVENT_BYTES));
  const bytes = new Uint8Array(outputBuffer(v, EVENT_BYTES), 0, EVENT_BYTES);
  v.setUint8(0, BIN_EVENT);
  v.setUint8(1, uint(event.attacker, SEATS - 1));
  v.setInt8(2, event.victim === -1 ? -1 : uint(event.victim, SEATS - 1));
  v.setUint8(3, weaponIndex(event.weapon) | (event.headshot ? 16 : 0)
    | (event.killed ? 32 : 0) | (event.continuation ? 64 : 0));
  v.setUint32(4, uint(event.id), true);
  v.setUint16(8, uint(event.life, 0xffff), true);
  v.setUint16(10, uint(event.victimLife, 0xffff), true);
  v.setUint16(12, uint(event.round, 0xffff), true);
  v.setUint16(14, Math.min(0xffff, Math.round(Math.max(0, finite(event.damage)) * DAMAGE)), true);
  short(v, 16, event.ox, PLACE); short(v, 18, event.oy, PLACE); short(v, 20, event.oz, PLACE);
  short(v, 22, event.tx, PLACE); short(v, 24, event.ty, PLACE); short(v, 26, event.tz, PLACE);
  v.setUint16(28, uint(event.medals, 0xffff), true);
  v.setUint8(30, Math.min(255, uint(event.multi)));
  v.setUint8(31, Math.min(255, uint(event.streak)));
  return bytes;
}

export function decodeEvent(data: Frame, out?: CombatEvent): CombatEvent {
  const v = frame(data, BIN_EVENT, EVENT_BYTES);
  const attacker = v.getUint8(1), victim = v.getInt8(2), flags = v.getUint8(3);
  if (attacker >= SEATS || victim < -1 || victim >= SEATS || flags & 128) throw new RangeError('Invalid combat event');
  const weapon = weaponAt(flags & 15);
  out ??= emptyEvent();
  out.attacker = attacker;
  out.victim = victim;
  out.weapon = weapon;
  out.headshot = (flags & 16) !== 0;
  out.killed = (flags & 32) !== 0;
  out.continuation = (flags & 64) !== 0;
  out.id = v.getUint32(4, true);
  out.life = v.getUint16(8, true);
  out.victimLife = v.getUint16(10, true);
  out.round = v.getUint16(12, true);
  out.damage = v.getUint16(14, true) / DAMAGE;
  out.ox = v.getInt16(16, true) / PLACE; out.oy = v.getInt16(18, true) / PLACE; out.oz = v.getInt16(20, true) / PLACE;
  out.tx = v.getInt16(22, true) / PLACE; out.ty = v.getInt16(24, true) / PLACE; out.tz = v.getInt16(26, true) / PLACE;
  out.medals = v.getUint16(28, true);
  out.multi = v.getUint8(30);
  out.streak = v.getUint8(31);
  return out;
}
