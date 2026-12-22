import type { Cosmetics, FighterSnap, GameEvent, LobbyPlayer, SnapshotMsg } from './protocol.ts';
import type { RoundPhase, TeamId, WeaponId } from '../game/types.ts';
import type { InputMsg } from './protocol.ts';

export const BIN_INPUT = 1;
export const BIN_SNAPSHOT = 2;
export const BIN_PING = 3;
export const BIN_PONG = 4;

const PHASES: RoundPhase[] = ['lobby', 'countdown', 'buy', 'live', 'round_end', 'match', 'extract', 'liquidated', 'banked'];
// Keep existing wire indices; the buy-menu order is deliberately different.
const WEAPONS: WeaponId[] = ['smg', 'rifle', 'm4', 'pistol', 'deagle', 'rail', 'g18', 'mpx', 'vulcan', 'knife'];
const TEAMS: TeamId[] = ['emerald', 'crimson'];
const VISORS: Cosmetics['visor'][] = ['emerald', 'cyan', 'gold', 'crimson', 'violet'];
const ARMORS: Cosmetics['armor'][] = ['obsidian', 'carbon', 'desert', 'arctic'];
const HEADS: Cosmetics['headgear'][] = ['helmet', 'hood', 'cyber'];

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export function isBinaryPayload(data: ArrayBuffer | Uint8Array | string): boolean {
  if (typeof data === 'string') return false;
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  const type = bytes[0] ?? 0;
  return type >= BIN_INPUT && type <= BIN_PONG;
}

export function encodeInput(input: InputMsg, rttMs = 0): ArrayBuffer {
  const buf = new ArrayBuffer(28);
  const v = new DataView(buf);
  v.setUint8(0, BIN_INPUT);
  v.setUint16(1, input.seq & 0xffff, true);
  v.setFloat32(3, input.mx, true);
  v.setFloat32(7, input.mz, true);
  v.setFloat32(11, input.yaw, true);
  v.setFloat32(15, input.pitch, true);
  let flags = 0;
  if (input.fire) flags |= 1;
  if (input.ads) flags |= 2;
  if (input.jump) flags |= 4;
  if (input.crouch) flags |= 8;
  if (input.reload) flags |= 16;
  if (input.walk) flags |= 32;
  if (input.mobile) flags |= 64;
  v.setUint8(19, flags);
  v.setUint8(20, input.slot);
  v.setUint16(21, Math.max(0, Math.min(1000, Math.round(rttMs))), true);
  return buf;
}

export function decodeInput(data: ArrayBuffer | Uint8Array): InputMsg & { rttMs: number } {
  const v = viewOf(data);
  const flags = v.getUint8(19);
  return {
    type: 'input',
    seq: v.getUint16(1, true),
    mx: v.getFloat32(3, true),
    mz: v.getFloat32(7, true),
    yaw: v.getFloat32(11, true),
    pitch: v.getFloat32(15, true),
    fire: (flags & 1) !== 0,
    ads: (flags & 2) !== 0,
    jump: (flags & 4) !== 0,
    crouch: (flags & 8) !== 0,
    reload: (flags & 16) !== 0,
    walk: (flags & 32) !== 0,
    mobile: (flags & 64) !== 0,
    slot: Math.max(0, Math.min(3, v.getUint8(20))) as 0 | 1 | 2 | 3,
    rttMs: v.getUint16(21, true),
  };
}

export function encodePing(clientTime: number): ArrayBuffer {
  const buf = new ArrayBuffer(9);
  const v = new DataView(buf);
  v.setUint8(0, BIN_PING);
  v.setFloat64(1, clientTime, true);
  return buf;
}

export function encodePong(clientTime: number): ArrayBuffer {
  const buf = new ArrayBuffer(9);
  const v = new DataView(buf);
  v.setUint8(0, BIN_PONG);
  v.setFloat64(1, clientTime, true);
  return buf;
}

export function decodePingTime(data: ArrayBuffer | Uint8Array): number {
  return viewOf(data).getFloat64(1, true);
}

export function encodeSnapshot(snap: SnapshotMsg): ArrayBuffer {
  const chunks: Uint8Array[] = [];
  const header = new ArrayBuffer(24);
  const hv = new DataView(header);
  hv.setUint8(0, BIN_SNAPSHOT);
  hv.setFloat64(1, snap.t, true);
  hv.setUint8(9, Math.max(0, PHASES.indexOf(snap.phase)));
  hv.setFloat32(10, snap.phaseTime, true);
  hv.setUint8(14, snap.scoreEmerald & 0xff);
  hv.setUint8(15, snap.scoreCrimson & 0xff);
  hv.setUint8(16, snap.round & 0xff);
  hv.setUint16(17, snap.online & 0xffff, true);
  hv.setUint8(19, snap.humans & 0xff);
  hv.setUint8(20, snap.queue & 0xff);
  hv.setUint8(21, snap.fighters.length & 0xff);
  hv.setUint8(22, snap.lobby.length & 0xff);
  hv.setUint8(23, snap.events.length & 0xff);
  chunks.push(new Uint8Array(header));
  chunks.push(encodeString(snap.banner));
  for (const f of snap.fighters) chunks.push(encodeFighter(f));
  for (const p of snap.lobby) chunks.push(encodeLobby(p));
  for (const ev of snap.events) chunks.push(encodeEvent(ev));
  return concat(chunks);
}

export function decodeSnapshot(data: ArrayBuffer | Uint8Array): SnapshotMsg {
  const bytes = asBytes(data);
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let o = 1;
  const t = v.getFloat64(o, true);
  o += 8;
  const phase = PHASES[v.getUint8(o)] ?? 'lobby';
  o += 1;
  const phaseTime = v.getFloat32(o, true);
  o += 4;
  const scoreEmerald = v.getUint8(o);
  o += 1;
  const scoreCrimson = v.getUint8(o);
  o += 1;
  const round = v.getUint8(o);
  o += 1;
  const online = v.getUint16(o, true);
  o += 2;
  const humans = v.getUint8(o);
  o += 1;
  const queue = v.getUint8(o);
  o += 1;
  const fighterCount = v.getUint8(o);
  o += 1;
  const lobbyCount = v.getUint8(o);
  o += 1;
  const eventCount = v.getUint8(o);
  o += 1;
  const bannerRead = decodeString(bytes, o);
  o = bannerRead.offset;
  const fighters: FighterSnap[] = [];
  for (let i = 0; i < fighterCount; i++) {
    const read = decodeFighter(bytes, o);
    fighters.push(read.value);
    o = read.offset;
  }
  const lobby: LobbyPlayer[] = [];
  for (let i = 0; i < lobbyCount; i++) {
    const read = decodeLobby(bytes, o);
    lobby.push(read.value);
    o = read.offset;
  }
  const events: GameEvent[] = [];
  for (let i = 0; i < eventCount; i++) {
    const read = decodeEvent(bytes, o);
    events.push(read.value);
    o = read.offset;
  }
  return {
    type: 'snapshot',
    t,
    phase,
    phaseTime,
    scoreEmerald,
    scoreCrimson,
    round,
    banner: bannerRead.value,
    online,
    humans,
    queue,
    fighters,
    lobby,
    events,
  };
}

export function decodeBinaryMessage(data: ArrayBuffer | Uint8Array):
  | { kind: 'input'; input: InputMsg & { rttMs: number } }
  | { kind: 'snapshot'; snap: SnapshotMsg }
  | { kind: 'ping'; clientTime: number }
  | { kind: 'pong'; clientTime: number }
  | null {
  const bytes = asBytes(data);
  const type = bytes[0] ?? 0;
  if (type === BIN_INPUT) return { kind: 'input', input: decodeInput(bytes) };
  if (type === BIN_SNAPSHOT) return { kind: 'snapshot', snap: decodeSnapshot(bytes) };
  if (type === BIN_PING) return { kind: 'ping', clientTime: decodePingTime(bytes) };
  if (type === BIN_PONG) return { kind: 'pong', clientTime: decodePingTime(bytes) };
  return null;
}

function encodeFighter(f: FighterSnap): Uint8Array {
  const name = encodeString(f.name);
  const buf = new Uint8Array(57 + name.length);
  const v = new DataView(buf.buffer);
  let o = 0;
  v.setUint8(o, f.id);
  o += 1;
  v.setUint8(o, f.kind === 'human' ? 1 : 0);
  o += 1;
  v.setUint8(o, f.team === 'crimson' ? 1 : 0);
  o += 1;
  v.setFloat32(o, f.x, true);
  o += 4;
  v.setFloat32(o, f.y, true);
  o += 4;
  v.setFloat32(o, f.z, true);
  o += 4;
  v.setFloat32(o, f.yaw, true);
  o += 4;
  v.setFloat32(o, f.pitch, true);
  o += 4;
  v.setFloat32(o, f.vx, true);
  o += 4;
  v.setFloat32(o, f.vy, true);
  o += 4;
  v.setFloat32(o, f.vz, true);
  o += 4;
  v.setUint8(o, Math.max(0, Math.min(255, Math.round(f.health))));
  o += 1;
  v.setUint8(o, Math.max(0, Math.min(255, Math.round(f.armor))));
  o += 1;
  let flags = 0;
  if (f.alive) flags |= 1;
  if (f.onGround) flags |= 2;
  if (f.crouching) flags |= 4;
  v.setUint8(o, flags);
  o += 1;
  v.setUint8(o, weaponIndex(f.weapon));
  o += 1;
  v.setUint8(o, f.mag & 0xff);
  o += 1;
  v.setUint8(o, f.reserve & 0xff);
  o += 1;
  v.setFloat32(o, f.reload, true);
  o += 4;
  v.setUint8(o, Math.round(f.height) & 0xff);
  o += 1;
  v.setUint8(o, Math.round(f.eye) & 0xff);
  o += 1;
  v.setUint8(o, f.kills & 0xff);
  o += 1;
  v.setUint8(o, f.deaths & 0xff);
  o += 1;
  v.setUint8(o, f.headshots & 0xff);
  o += 1;
  v.setUint16(o, Math.max(0, Math.min(65535, Math.round(f.cash))), true);
  o += 2;
  v.setUint8(o, f.primary ? weaponIndex(f.primary) : 255);
  o += 1;
  v.setUint8(o, weaponIndex(f.secondary));
  o += 1;
  v.setUint8(o, Math.max(0, VISORS.indexOf(f.cosmetics.visor)));
  o += 1;
  v.setUint8(o, Math.max(0, ARMORS.indexOf(f.cosmetics.armor)));
  o += 1;
  v.setUint8(o, Math.max(0, HEADS.indexOf(f.cosmetics.headgear)));
  o += 1;
  buf.set(name, o);
  return buf;
}

function decodeFighter(bytes: Uint8Array, start: number): { value: FighterSnap; offset: number } {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let o = start;
  const id = v.getUint8(o);
  o += 1;
  const kind = v.getUint8(o) === 1 ? 'human' : 'bot';
  o += 1;
  const team = TEAMS[v.getUint8(o)] ?? 'emerald';
  o += 1;
  const x = v.getFloat32(o, true);
  o += 4;
  const y = v.getFloat32(o, true);
  o += 4;
  const z = v.getFloat32(o, true);
  o += 4;
  const yaw = v.getFloat32(o, true);
  o += 4;
  const pitch = v.getFloat32(o, true);
  o += 4;
  const vx = v.getFloat32(o, true);
  o += 4;
  const vy = v.getFloat32(o, true);
  o += 4;
  const vz = v.getFloat32(o, true);
  o += 4;
  const health = v.getUint8(o);
  o += 1;
  const armor = v.getUint8(o);
  o += 1;
  const flags = v.getUint8(o);
  o += 1;
  const weapon = WEAPONS[v.getUint8(o)] ?? 'pistol';
  o += 1;
  const mag = v.getUint8(o);
  o += 1;
  const reserve = v.getUint8(o);
  o += 1;
  const reload = v.getFloat32(o, true);
  o += 4;
  const height = v.getUint8(o);
  o += 1;
  const eye = v.getUint8(o);
  o += 1;
  const kills = v.getUint8(o);
  o += 1;
  const deaths = v.getUint8(o);
  o += 1;
  const headshots = v.getUint8(o);
  o += 1;
  const cash = v.getUint16(o, true);
  o += 2;
  const primaryIdx = v.getUint8(o);
  o += 1;
  const secondary = WEAPONS[v.getUint8(o)] ?? 'pistol';
  o += 1;
  const visor = VISORS[v.getUint8(o)] ?? 'emerald';
  o += 1;
  const armorId = ARMORS[v.getUint8(o)] ?? 'obsidian';
  o += 1;
  const headgear = HEADS[v.getUint8(o)] ?? 'helmet';
  o += 1;
  const nameRead = decodeString(bytes, o);
  return {
    offset: nameRead.offset,
    value: {
      id,
      kind,
      name: nameRead.value,
      team,
      x,
      y,
      z,
      yaw,
      pitch,
      vx,
      vy,
      vz,
      health,
      armor,
      alive: (flags & 1) !== 0,
      onGround: (flags & 2) !== 0,
      crouching: (flags & 4) !== 0,
      weapon,
      mag,
      reserve,
      reload,
      height,
      eye,
      kills,
      deaths,
      headshots,
      cash,
      primary: primaryIdx === 255 ? null : (WEAPONS[primaryIdx] ?? null),
      secondary,
      cosmetics: { visor, armor: armorId, headgear },
    },
  };
}

function encodeLobby(p: LobbyPlayer): Uint8Array {
  const name = encodeString(p.name);
  const buf = new Uint8Array(6 + name.length);
  buf[0] = p.slot;
  buf[1] = p.team === 'crimson' ? 1 : 0;
  buf[2] = Math.max(0, VISORS.indexOf(p.cosmetics.visor));
  buf[3] = Math.max(0, ARMORS.indexOf(p.cosmetics.armor));
  buf[4] = Math.max(0, HEADS.indexOf(p.cosmetics.headgear));
  buf[5] = weaponIndex(p.primary);
  buf.set(name, 6);
  return buf;
}

function decodeLobby(bytes: Uint8Array, start: number): { value: LobbyPlayer; offset: number } {
  const slot = bytes[start] ?? 0;
  const team = TEAMS[bytes[start + 1] ?? 0] ?? 'emerald';
  const visor = VISORS[bytes[start + 2] ?? 0] ?? 'emerald';
  const armor = ARMORS[bytes[start + 3] ?? 0] ?? 'obsidian';
  const headgear = HEADS[bytes[start + 4] ?? 0] ?? 'helmet';
  const primary = WEAPONS[bytes[start + 5] ?? 3] ?? 'pistol';
  const nameRead = decodeString(bytes, start + 6);
  return {
    offset: nameRead.offset,
    value: { slot, name: nameRead.value, team, cosmetics: { visor, armor, headgear }, primary },
  };
}

function encodeEvent(ev: GameEvent): Uint8Array {
  if (ev.kind === 'shot') {
    const buf = new ArrayBuffer(27);
    const v = new DataView(buf);
    v.setUint8(0, 1);
    v.setUint8(1, ev.id);
    v.setFloat32(2, ev.ox, true);
    v.setFloat32(6, ev.oy, true);
    v.setFloat32(10, ev.oz, true);
    v.setFloat32(14, ev.tx, true);
    v.setFloat32(18, ev.ty, true);
    v.setFloat32(22, ev.tz, true);
    v.setUint8(26, weaponIndex(ev.weapon));
    return new Uint8Array(buf);
  }
  if (ev.kind === 'hit') {
    const buf = new ArrayBuffer(8);
    const v = new DataView(buf);
    v.setUint8(0, 2);
    v.setUint8(1, ev.attacker);
    v.setUint8(2, ev.victim);
    v.setFloat32(3, ev.damage, true);
    v.setUint8(7, (ev.headshot ? 1 : 0) | (ev.killed ? 2 : 0));
    return new Uint8Array(buf);
  }
  const killer = encodeString(ev.killer);
  const victim = encodeString(ev.victim);
  const weapon = encodeString(ev.weapon);
  const buf = new Uint8Array(2 + killer.length + victim.length + weapon.length);
  buf[0] = 3;
  buf[1] = ev.headshot ? 1 : 0;
  let o = 2;
  buf.set(killer, o);
  o += killer.length;
  buf.set(victim, o);
  o += victim.length;
  buf.set(weapon, o);
  return buf;
}

function decodeEvent(bytes: Uint8Array, start: number): { value: GameEvent; offset: number } {
  const kind = bytes[start] ?? 0;
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (kind === 1) {
    return {
      offset: start + 27,
      value: {
        kind: 'shot',
        id: bytes[start + 1] ?? 0,
        ox: v.getFloat32(start + 2, true),
        oy: v.getFloat32(start + 6, true),
        oz: v.getFloat32(start + 10, true),
        tx: v.getFloat32(start + 14, true),
        ty: v.getFloat32(start + 18, true),
        tz: v.getFloat32(start + 22, true),
        weapon: WEAPONS[bytes[start + 26] ?? 3] ?? 'pistol',
      },
    };
  }
  if (kind === 2) {
    const flags = bytes[start + 7] ?? 0;
    return {
      offset: start + 8,
      value: {
        kind: 'hit',
        attacker: bytes[start + 1] ?? 0,
        victim: bytes[start + 2] ?? 0,
        damage: v.getFloat32(start + 3, true),
        headshot: (flags & 1) !== 0,
        killed: (flags & 2) !== 0,
      },
    };
  }
  const killer = decodeString(bytes, start + 2);
  const victim = decodeString(bytes, killer.offset);
  const weapon = decodeString(bytes, victim.offset);
  return {
    offset: weapon.offset,
    value: {
      kind: 'kill',
      killer: killer.value,
      victim: victim.value,
      weapon: weapon.value,
      headshot: (bytes[start + 1] ?? 0) !== 0,
    },
  };
}

function encodeString(value: string): Uint8Array {
  const raw = encoder.encode(value.slice(0, 48));
  const out = new Uint8Array(1 + raw.length);
  out[0] = raw.length;
  out.set(raw, 1);
  return out;
}

function decodeString(bytes: Uint8Array, start: number): { value: string; offset: number } {
  const len = bytes[start] ?? 0;
  const slice = bytes.subarray(start + 1, start + 1 + len);
  return { value: decoder.decode(slice), offset: start + 1 + len };
}

function weaponIndex(id: WeaponId): number {
  const i = WEAPONS.indexOf(id);
  return i < 0 ? 3 : i;
}

function concat(chunks: Uint8Array[]): ArrayBuffer {
  let total = 0;
  for (const c of chunks) total += c.length;
  const out = new Uint8Array(total);
  let o = 0;
  for (const c of chunks) {
    out.set(c, o);
    o += c.length;
  }
  return out.buffer;
}

function asBytes(data: ArrayBuffer | Uint8Array): Uint8Array {
  return data instanceof Uint8Array ? data : new Uint8Array(data);
}

function viewOf(data: ArrayBuffer | Uint8Array): DataView {
  const bytes = asBytes(data);
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}
