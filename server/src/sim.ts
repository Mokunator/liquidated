import { randomUUID } from 'node:crypto';
import { COUNTDOWN_TIME, RESPAWN_TIME, ROUND_END_TIME, TICK_DT, TICK_RATE } from '../../src/game/constants.ts';
import { ArenaStep, capturePlayer } from '../../src/game/engine/arenaStep.ts';
import { losClear } from '../../src/game/engine/collision.ts';
import { Player } from '../../src/game/entities/player.ts';
import { buildBrushes, teamSpawns, type ArenaId } from '../../src/game/maps/map.ts';
import { PRIMARY_IDS, SECONDARY_IDS, type TeamId, type WeaponId } from '../../src/game/types.ts';
import {
  emptyInput, emptySnapshot, RECONNECT_MS, ROUND_SECONDS, SEATS, SERVER_HZ, VISOR_COLORS,
  type ArenaPhase, type CombatEvent, type Cosmetics, type InputMsg, type LobbyPlayer, type RoomStatus,
} from '../../src/net/protocol.ts';
import { ArenaCombat, PoseHistory } from './arenaCombat.ts';

export interface Identity extends Cosmetics {
  wallet: string;
  callsign: string;
}

export interface RoundStats {
  wallet: string;
  liquidations: number;
  deaths: number;
  headshots: number;
  wins: number;
}

export interface RoundReport {
  id: string;
  players: RoundStats[];
}

const INPUT_CAPACITY = 16;
const RESPAWN_TICKS = Math.round(RESPAWN_TIME * SERVER_HZ);
const PROTECTION_SECONDS = 1.25;
const maps = { mirage: buildBrushes('mirage'), apex: buildBrushes('apex') };

class Seat implements LobbyPlayer {
  readonly player = new Player();
  readonly history = new PoseHistory();
  readonly name: string;
  readonly wallet: string;
  readonly id: number;
  readonly cosmetics: Cosmetics;
  readonly primary: WeaponId;
  readonly secondary: WeaponId;
  team: TeamId;
  life = 0;
  connected = true;
  expires = 0;
  rtt = 0;
  ack = 0;
  respawnAt = 0;
  private lastSeq = 0;
  private lastTick = -Infinity;
  private readonly held = emptyInput();
  private readonly queue = Array.from({ length: INPUT_CAPACITY }, emptyInput);
  private read = 0;
  private write = 0;

  constructor(id: number, identity: Identity, team: TeamId, primary: WeaponId, secondary: WeaponId) {
    this.id = id;
    this.name = identity.callsign;
    this.wallet = identity.wallet;
    this.cosmetics = { visor: identity.visor, headgear: identity.headgear, armor: identity.armor };
    this.team = team;
    this.primary = PRIMARY_IDS.includes(primary) ? primary : 'rifle';
    this.secondary = SECONDARY_IDS.includes(secondary) ? secondary : 'pistol';
    this.player.applyLoadout(this.primary, this.secondary, VISOR_COLORS[identity.visor]);
  }

  resetInput(): void {
    this.read = this.write = 0;
    this.lastSeq = this.ack;
    this.lastTick = -Infinity;
    this.held.yaw = this.player.yaw;
    this.held.pitch = this.player.pitch;
  }

  enqueue(input: InputMsg): void {
    if (!this.connected || input.life !== this.life || !this.player.alive || input.seq <= this.lastSeq) return;
    this.lastSeq = input.seq;
    // Discard stale commands after a TCP stall rather than moving faster to catch up.
    if (this.write - this.read === INPUT_CAPACITY) this.read = this.write - 2;
    Object.assign(this.queue[this.write++ % INPUT_CAPACITY]!, input);
  }

  next(tick: number): InputMsg {
    const held = this.held;
    if (this.read !== this.write) {
      const cmd = this.queue[this.read++ % INPUT_CAPACITY]!;
      this.ack = cmd.seq;
      this.lastTick = tick;
      held.mx = cmd.mx; held.mz = cmd.mz;
      held.walk = cmd.walk; held.crouch = cmd.crouch; held.ads = cmd.ads;
      held.yaw = cmd.yaw; held.pitch = cmd.pitch;
      return cmd;
    }
    // Never repeat trigger, jump, switch or reload edges.
    if (tick - this.lastTick > 2) {
      held.mx = held.mz = 0;
      held.walk = held.crouch = held.ads = false;
    }
    return held;
  }
}

/** Exactly one drop-in TDM room per arena process. No database, socket or
 * real-time timer inside this class: tests advance the same 60 Hz clock. */
export class ArenaSim {
  private readonly slots: (Seat | null)[] = Array(SEATS).fill(null);
  private readonly step = new ArenaStep();
  private readonly combat = new ArenaCombat();
  private readonly frame = emptySnapshot();
  private readonly departed = new Map<string, RoundStats>();
  private epoch = 0;
  private remaining = 0;
  private substeps = 0;
  private tickNo = 0;
  private round = 0;
  private now = 0;
  private emerald = 0;
  private crimson = 0;
  arena: ArenaId = 'mirage';
  phase: ArenaPhase = 'warmup';
  revision = 0;
  onEvent: (event: CombatEvent) => void = () => {};
  onResult: (report: RoundReport) => void = () => {};

  get brushes() { return maps[this.arena]; }
  get phaseTime(): number { return this.remaining / SERVER_HZ; }

  status(): RoomStatus {
    return { arena: this.arena, phase: this.phase, phaseTime: this.phaseTime,
      humans: this.count(true), occupied: this.count(false) };
  }

  private count(online: boolean, team?: TeamId): number {
    let n = 0;
    for (const s of this.slots) if (s && (!online || s.connected) && (!team || s.team === team)) n++;
    return n;
  }

  roster(): LobbyPlayer[] {
    const roster: LobbyPlayer[] = [];
    for (const s of this.slots) if (s) {
      const { id, name, team, cosmetics, primary, secondary } = s;
      roster.push({ id, name, team, cosmetics, primary, secondary });
    }
    return roster;
  }

  slotOf(wallet: string): number {
    return this.slots.findIndex(s => s?.wallet === wallet);
  }

  join(identity: Identity, primary: WeaponId, secondary: WeaponId): number {
    const existing = this.slots[this.slotOf(identity.wallet)];
    if (existing) {
      existing.connected = true;
      existing.expires = 0;
      existing.resetInput();
      this.revision++;
      return existing.id;
    }
    const id = this.slots.indexOf(null);
    if (id < 0) return -1;
    const team = this.count(false, 'emerald') <= this.count(false, 'crimson') ? 'emerald' : 'crimson';
    const s = this.slots[id] = new Seat(id, identity, team, primary, secondary);
    this.spawn(s, this.phase === 'live');
    this.revision++;
    this.checkStart();
    return id;
  }

  disconnect(id: number, now: number): void {
    const s = this.slots[id];
    if (!s) return;
    s.connected = false;
    s.expires = now + RECONNECT_MS;
    s.resetInput();
    this.revision++;
    this.checkStart();
  }

  leave(id: number): void {
    const s = this.slots[id];
    if (!s) return;
    if (this.phase === 'live') this.record(s, false);
    this.slots[id] = null;
    this.revision++;
    if (this.count(false) === 0) {
      if (this.phase === 'live') this.report();
      this.reset(false);
    } else this.checkStart();
  }

  setInput(id: number, input: InputMsg): void { this.slots[id]?.enqueue(input); }

  setRtt(id: number, ms: number): void {
    const s = this.slots[id];
    if (s && Number.isFinite(ms)) s.rtt = Math.max(0, Math.min(ms, 200));
  }

  private checkStart(): void {
    if (this.phase !== 'warmup' && this.phase !== 'countdown') return;
    if (this.count(true) < 2) {
      this.phase = 'warmup';
      this.remaining = 0;
      return;
    }
    if (this.phase === 'countdown') return;
    this.balance();
    if (this.count(true, 'emerald') && this.count(true, 'crimson')) {
      this.phase = 'countdown';
      this.remaining = COUNTDOWN_TIME * SERVER_HZ;
    }
  }

  private balance(): void {
    // Only between rounds. No mid-fight swaps, not even when a player quits.
    let n = 0;
    for (const s of this.slots) if (s?.connected) s.team = n++ % 2 ? 'crimson' : 'emerald';
    for (const s of this.slots) if (s && !s.connected) s.team = n++ % 2 ? 'crimson' : 'emerald';
    this.revision++;
  }

  private spawn(s: Seat, protect: boolean): void {
    const spots = teamSpawns(s.team);
    let best = spots[0]!, high = -Infinity;
    for (const spot of spots) {
      let score = 0;
      for (const other of this.slots) {
        if (!other || other === s || !other.player.alive) continue;
        const q = other.player, pos = q.pos;
        const dist = Math.hypot(spot.x - pos.x, spot.z - pos.z);
        if (dist < 48) score -= 10000;
        if (protect && other.team !== s.team) {
          score += Math.min(dist, 600);
          if (losClear(spot.x, spot.y + 64, spot.z, pos.x, pos.y + q.eye, pos.z, this.brushes)) score -= 1200;
        }
      }
      if (score > high) { best = spot; high = score; }
    }
    const p = s.player;
    p.spawn(best.x, best.y, best.z, this.brushes);
    p.yaw = s.team === 'emerald' ? Math.PI : 0;
    p.spawnProtect = protect ? PROTECTION_SECONDS : 0;
    s.life = ++this.epoch;
    s.ack = s.respawnAt = 0;
    s.resetInput();
    s.history.clear();
    s.history.push(this.now, p);
  }

  private start(): void {
    this.phase = 'live';
    this.round++;
    this.remaining = ROUND_SECONDS * SERVER_HZ;
    // Ignore old warm-up positions while assigning distinct team starts.
    for (const s of this.slots) if (s) s.player.alive = false;
    for (const s of this.slots) if (s) this.spawn(s, false);
  }

  private reset(rotate: boolean): void {
    if (rotate) this.arena = this.arena === 'mirage' ? 'apex' : 'mirage';
    this.phase = 'warmup';
    this.emerald = this.crimson = this.remaining = 0;
    this.departed.clear();
    this.checkStart();
    for (const s of this.slots) if (s) {
      const p = s.player;
      p.kills = p.deaths = p.headshots = p.damageDealt = 0;
      this.spawn(s, false);
    }
  }

  private record(s: Seat, won: boolean): void {
    const old = this.departed.get(s.wallet);
    this.departed.set(s.wallet, {
      wallet: s.wallet, wins: won ? 1 : 0,
      liquidations: (old?.liquidations ?? 0) + s.player.kills,
      deaths: (old?.deaths ?? 0) + s.player.deaths,
      headshots: (old?.headshots ?? 0) + s.player.headshots,
    });
  }

  private report(): void {
    const winner = this.emerald === this.crimson ? null : this.emerald > this.crimson ? 'emerald' : 'crimson';
    for (const s of this.slots) if (s) this.record(s, s.team === winner);
    this.onResult({ id: randomUUID(), players: Array.from(this.departed.values()) });
    this.departed.clear();
  }

  tick(now: number): void {
    this.tickNo++;
    this.now = now;
    for (const s of this.slots) if (s && !s.connected && now >= s.expires) this.leave(s.id);
    if (this.phase === 'results') {
      if (--this.remaining === 0) this.reset(true);
      return;
    }
    if (this.phase === 'countdown' && --this.remaining === 0) { this.start(); return; }
    const live = this.phase === 'live';
    for (const s of this.slots) {
      if (!s || s.player.alive) continue;
      if (!s.respawnAt) s.respawnAt = this.tickNo + RESPAWN_TICKS - 1;
      s.player.respawn = (s.respawnAt - this.tickNo) / SERVER_HZ;
      if (this.tickNo >= s.respawnAt) this.spawn(s, true);
    }

    // Exactly 128 movement microsteps per second inside the 60 Hz room tick.
    // Receiving more packets never creates simulation time.
    this.substeps += TICK_RATE;
    while (this.substeps >= SERVER_HZ) {
      this.substeps -= SERVER_HZ;
      const time = now / 1000 - Math.floor(this.substeps / SERVER_HZ) * TICK_DT;
      for (const s of this.slots) {
        if (!s || !s.player.alive || !s.connected) continue;
        const cmd = s.next(this.tickNo);
        if (!this.step.run(s.player, cmd, this.brushes, time, this.phase !== 'countdown', live)) continue;
        if (live) {
          const kills = this.combat.fire(s, this.slots, cmd, this.step, this.brushes, now, this.round, this.onEvent);
          if (s.team === 'emerald') this.emerald += kills;
          else this.crimson += kills;
        }
      }
    }
    for (const s of this.slots) if (s?.player.alive) s.history.push(now, s.player);
    if (live && --this.remaining === 0) {
      this.phase = 'results';
      this.remaining = ROUND_END_TIME * SERVER_HZ;
      this.report();
    }
  }

  snapshot() {
    const frame = this.frame;
    frame.t = this.now;
    frame.tick = this.tickNo;
    frame.phase = this.phase;
    frame.phaseTime = this.phaseTime;
    frame.round = this.round;
    frame.arena = this.arena;
    frame.humans = this.count(true);
    frame.occupied = this.count(false);
    frame.scoreEmerald = this.emerald;
    frame.scoreCrimson = this.crimson;
    for (const f of frame.fighters) {
      const seat = this.slots[f.id];
      f.active = !!seat;
      if (!seat) continue;
      f.life = seat.life;
      f.connected = seat.connected;
      f.team = seat.team;
      f.ack = seat.ack;
      capturePlayer(f, seat.player);
    }
    return frame;
  }
}
