import { randomInt } from 'node:crypto';
import { encodeEvent, encodeWorld, EVENT_BYTES, MAX_SNAPSHOT_BYTES } from '../../src/net/binary.ts';
import { ARENA_IDS, battleNav } from '../../src/game/maps/map.ts';
import { MAX_MINUTES, MIN_MINUTES, MODE_IDS, MODES, PARTY_MODES, type ModeId, type RoomConfig } from '../../src/game/modes.ts';
import type { WeaponId } from '../../src/game/types.ts';
import {
  RECONNECT_MS, SEATS, type CombatEvent, type JoinTarget, type MatchReward, type RoomInfo, type SelfSnap, type ServerMsg,
} from '../../src/net/protocol.ts';
import { ArenaSim, type Identity, type RoundReport } from './sim.ts';

export interface Player extends Identity {
  rating: number;
}

/** A connection, as far as a room is concerned. */
export interface Guest {
  readonly player: Player;
  readonly ip: string;
  readonly rtt: number;
  readonly lastEvent: number;
  send(msg: ServerMsg): void;
  /** Copies `world`, so the same buffer serves the whole room. */
  frame(world: Uint8Array, self: SelfSnap | null, seconds: number): void;
  event(bytes: Uint8Array): void;
}

/** A camera. It hears the match and never takes a seat. */
export interface Watcher {
  send(msg: ServerMsg): void;
  frame(world: Uint8Array, self: SelfSnap | null, seconds: number): void;
  event(bytes: Uint8Array): void;
}

// No I, L, O, 0 or 1: codes get read out loud.
const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 5;
const HOSTED_LINGER_MS = 60_000;
export const normalizeCode = (code: unknown): string => String(code ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);

export class Room {
  readonly code: string;
  readonly name: string;
  readonly open: boolean;
  /** Made by a player, rather than opened for the queue. */
  readonly host: string | null;
  readonly sim: ArenaSim;
  emptySince = 0;
  private readonly guests: (Guest | null)[] = Array(SEATS).fill(null);
  private readonly watchers = new Set<Watcher>();
  private readonly world = new DataView(new ArrayBuffer(MAX_SNAPSHOT_BYTES));
  private readonly bytes = new Uint8Array(this.world.buffer);
  private readonly kills = Array.from({ length: 32 }, () => ({ id: 0, at: 0, bytes: new Uint8Array(EVENT_BYTES) }));
  private cursor = 0;
  private revision = -1;

  constructor(code: string, name: string, open: boolean, host: string | null, sim: ArenaSim, report: (room: Room, r: RoundReport) => void) {
    this.code = code;
    this.name = name;
    this.open = open;
    this.host = host;
    this.sim = sim;
    sim.onEvent = this.event;
    sim.onResult = r => report(this, r);
  }

  info(): RoomInfo {
    const { sim } = this;
    return {
      code: this.code, name: this.name, mode: sim.modeId, map: sim.map.id, humans: sim.humans, bots: sim.botCount,
      seats: sim.seats, open: this.open, left: sim.phase === 'live' ? Math.ceil(sim.phaseTime) : 0,
    };
  }

  admit(guest: Guest, primary: WeaponId, secondary: WeaponId, now: number): number {
    const { sim } = this, resumed = sim.slotOf(guest.player.wallet) !== -1;
    const slot = sim.join(guest.player, primary, secondary);
    if (slot < 0) return -1;
    this.guests[slot] = guest;
    this.emptySince = 0;
    sim.setRtt(slot, guest.rtt);
    guest.send({ type: 'joined', slot, resumed, room: this.info() });
    this.publishRoster();
    if (resumed) for (let i = Math.max(0, this.cursor - this.kills.length); i < this.cursor; i++) {
      const kill = this.kills[i % this.kills.length]!;
      if (now - kill.at < RECONNECT_MS && kill.id > guest.lastEvent) guest.event(kill.bytes.slice());
    }
    return slot;
  }

  /** `deliberate` gives the seat up at once. A dropped connection keeps it for a while. */
  part(slot: number, deliberate: boolean, now: number): void {
    this.guests[slot] = null;
    if (deliberate) this.sim.leave(slot);
    else this.sim.disconnect(slot, now);
  }

  guestOf(wallet: string): Guest | null {
    return this.guests.find(g => g?.player.wallet === wallet) ?? null;
  }

  get watched(): number { return this.watchers.size; }

  watch(watcher: Watcher): void {
    this.watchers.add(watcher);
    this.emptySince = 0;
    watcher.send({ type: 'joined', slot: -1, resumed: false, room: this.info() });
    watcher.send({ type: 'roster', players: this.sim.roster() });
  }

  unwatch(watcher: Watcher): void { this.watchers.delete(watcher); }

  private readonly event = (e: CombatEvent): void => {
    const bytes = encodeEvent(e);
    if (e.killed) {
      const kill = this.kills[this.cursor++ % this.kills.length]!;
      kill.id = e.id;
      kill.at = performance.now();
      kill.bytes.set(bytes);
    }
    for (const guest of this.guests) guest?.event(bytes);
    for (const watcher of this.watchers) watcher.event(bytes);
  };

  private publishRoster(): void {
    this.revision = this.sim.revision;
    this.tell({ type: 'roster', players: this.sim.roster() });
  }

  tell(msg: ServerMsg, only?: (slot: number) => boolean): void {
    for (let i = 0; i < SEATS; i++) if (!only || only(i)) this.guests[i]?.send(msg);
    if (!only) for (const watcher of this.watchers) watcher.send(msg);
  }

  reward(rewards: ReadonlyMap<string, MatchReward>): void {
    for (const guest of this.guests) {
      const reward = guest && rewards.get(guest.player.wallet);
      if (reward) guest.send({ type: 'reward', reward });
    }
  }

  tick(now: number, broadcast: boolean): void {
    this.sim.tick(now);
    if (this.revision !== this.sim.revision) this.publishRoster();
    if (!broadcast) return;
    const snap = this.sim.snapshot();
    if (this.watchers.size) {
      const seen = this.bytes.subarray(0, encodeWorld(snap, this.world, false));
      for (const watcher of this.watchers) watcher.frame(seen, null, snap.t / 1000);
    }
    const shared = this.bytes.subarray(0, encodeWorld(snap, this.world));
    for (let i = 0; i < SEATS; i++) this.guests[i]?.frame(shared, this.sim.self(i), snap.t / 1000);
  }
}

type Report = (room: Room, report: RoundReport) => void;
export class RoomError extends Error {}

/** Every match on this server. Rooms open when somebody needs one and close
 * when the last person leaves, so an empty server does no work. */
export class Rooms {
  private readonly rooms = new Map<string, Room>();
  private readonly report: Report;
  private readonly limit: number;
  private stream: Room | null = null;

  constructor(report: Report, limit = 60) {
    this.report = report;
    this.limit = limit;
    // Routing data takes a moment on the largest map. Never pay for it mid-match.
    for (const id of ARENA_IDS) battleNav(id);
  }

  get size(): number { return this.rooms.size; }
  find(code: string): Room | undefined { return this.rooms.get(normalizeCode(code)); }
  all(): IterableIterator<Room> { return this.rooms.values(); }

  /** For the lobby browser. Fullest first, because that is what people want. */
  list(): RoomInfo[] {
    const rows: RoomInfo[] = [];
    for (const room of this.rooms.values()) if (room.open && !room.sim.rated && room.sim.humans) rows.push(room.info());
    return rows.sort((a, b) => b.humans - a.humans || a.name.localeCompare(b.name)).slice(0, 40);
  }

  place(target: JoinTarget, guest: Guest): Room {
    if ('code' in target) {
      const room = this.find(target.code);
      if (!room) throw new RoomError('That match has ended. Hit Play for another one.');
      if (room.sim.stream) throw new RoomError('That match has ended. Hit Play for another one.');
      if (room.sim.rated && room.sim.slotOf(guest.player.wallet) < 0) throw new RoomError('Ranked matches can’t be joined by code.');
      if (room.sim.slotOf(guest.player.wallet) < 0 && !room.sim.hasRoom()) throw new RoomError('That match is full. Try again in a moment.');
      return room;
    }
    if ('create' in target) return this.host(target.create, guest.player);
    const quick = target.quick === 'any' || MODE_IDS.includes(target.quick) ? target.quick : 'any';
    return quick === 'ranked' ? this.ranked(guest) : this.quick(quick, guest.player.wallet);
  }

  private quick(want: ModeId | 'any', wallet: string): Room {
    let best: Room | undefined;
    for (const room of this.rooms.values()) {
      const { sim } = room;
      if (sim.slotOf(wallet) >= 0) return room;
      if (!room.open || !sim.humans || !sim.hasRoom()) continue;
      if (want === 'any' ? !(PARTY_MODES as readonly ModeId[]).includes(sim.modeId) : sim.modeId !== want) continue;
      if (!best || sim.humans > best.sim.humans) best = room;
    }
    return best ?? this.open(MODES[want === 'any' ? 'tdm' : want].name, true, null, new ArenaSim({ mode: want === 'any' ? 'tdm' : want, bots: true }));
  }

  /** The closest rating among those already waiting. Nobody plays themselves
   * from a second window, or a friend on the same connection. */
  private ranked(guest: Guest): Room {
    let best: Room | undefined, gap = Infinity;
    for (const room of this.rooms.values()) {
      const { sim } = room;
      if (!sim.rated) continue;
      if (sim.slotOf(guest.player.wallet) >= 0) return room;
      if (sim.humans !== 1 || sim.phase !== 'warmup') continue;
      const waiting = room.guestOf(sim.bodies.find(s => s && !s.bot)!.wallet);
      if (!waiting || waiting.ip === guest.ip && guest.ip !== '') continue;
      const distance = Math.abs(waiting.player.rating - guest.player.rating);
      if (distance < gap) { best = room; gap = distance; }
    }
    return best ?? this.open(MODES.ranked.name, false, null, new ArenaSim({ mode: 'ranked' }));
  }

  private host(raw: RoomConfig, player: Player): Room {
    const mode = MODE_IDS.includes(raw?.mode) && raw.mode !== 'ranked' ? raw.mode : 'tdm';
    const whole = (value: unknown, low: number, high: number) => Math.min(high, Math.max(low, Math.round(Number(value)) || high));
    for (const room of this.rooms.values()) if (room.host === player.wallet && !room.sim.humans) this.rooms.delete(room.code);
    return this.open(`${player.callsign}’s match`, raw.open !== false, player.wallet, new ArenaSim({
      mode, map: ARENA_IDS.find(id => id === raw.map), seats: whole(raw.seats, 2, MODES[mode].seats),
      seconds: whole(raw.minutes, MIN_MINUTES, MAX_MINUTES) * 60, bots: raw.bots !== false,
    }));
  }

  private open(name: string, open: boolean, host: string | null, sim: ArenaSim): Room {
    if (this.rooms.size >= this.limit) throw new RoomError('The server is full right now. Try again in a minute.');
    let code: string;
    do code = Array.from({ length: CODE_LENGTH }, () => LETTERS[randomInt(LETTERS.length)]).join(''); while (this.rooms.has(code));
    const room = new Room(code, name, open, host, sim, this.report);
    this.rooms.set(code, room);
    return room;
  }

  /** Prefer a public match with people in it. Otherwise keep a bot room for the cameras. */
  pickWatch(): Room {
    let best: Room | undefined;
    for (const room of this.rooms.values()) {
      const { sim } = room;
      if (sim.stream || sim.rated || !room.open || !sim.humans) continue;
      if (!best || sim.humans > best.sim.humans || sim.humans === best.sim.humans && sim.phase === 'live' && best.sim.phase !== 'live') best = room;
    }
    return best ?? this.ensureStream();
  }

  private ensureStream(): Room {
    if (this.stream && this.rooms.get(this.stream.code) === this.stream) return this.stream;
    const sim = new ArenaSim({ mode: 'tdm', bots: true, stream: true });
    sim.prime();
    this.stream = this.open('Stream', false, null, sim);
    return this.stream;
  }

  tick(now: number, broadcast: boolean): void {
    for (const room of this.rooms.values()) {
      if (room.sim.humans || room.watched) { room.tick(now, broadcast); continue; }
      // A host may be reloading, or an invited friend still on the way.
      room.emptySince ||= now;
      if (now - room.emptySince >= (room.host ? HOSTED_LINGER_MS : 0)) {
        if (this.stream === room) this.stream = null;
        this.rooms.delete(room.code);
      }
    }
  }

  /** Before a deploy: everybody keeps what they earned so far. */
  close(): void {
    for (const room of this.rooms.values()) room.sim.close();
    this.rooms.clear();
    this.stream = null;
  }
}
