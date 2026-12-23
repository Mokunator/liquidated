import { randomUUID } from 'node:crypto';
import { COUNTDOWN_TIME, PLAYER_RADIUS, RESPAWN_TIME, ROUND_END_TIME, TICK_DT, TICK_RATE } from '../../src/game/constants.ts';
import type { Outfit } from '../../src/game/cosmetics/catalog.ts';
import { ArenaStep, capturePlayer } from '../../src/game/engine/arenaStep.ts';
import { losClear } from '../../src/game/engine/collision.ts';
import { Player } from '../../src/game/entities/player.ts';
import { loadMap, type ArenaId, type ArenaMap, type PowerKind, type PowerSpot, POWER_RETURN } from '../../src/game/maps/map.ts';
import { GUN_LADDER, medalBit, MODES, RAIL_ROUNDS, type ModeId, type ModeRules } from '../../src/game/modes.ts';
import { PRIMARY_IDS, SECONDARY_IDS, type TeamId, type WeaponId } from '../../src/game/types.ts';
import {
  emptyInput, emptySelf, emptySnapshot, RECONNECT_MS, SEATS, SERVER_HZ,
  type ArenaPhase, type CombatEvent, type InputMsg, type LobbyPlayer, type SelfSnap, type SnapshotMsg,
} from '../../src/net/protocol.ts';
import { ArenaCombat, PoseHistory, type Target } from './arenaCombat.ts';
import { BotBrain, recruit, type Body, type BotView } from './bots.ts';

export interface Identity {
  wallet: string;
  callsign: string;
  outfit: Outfit;
  level: number;
}

export interface SimRules {
  mode: ModeId;
  /** Left out, the mode's own maps rotate. */
  map?: ArenaId;
  seats?: number;
  seconds?: number;
  bots?: boolean;
  /** A camera-only room. Bots keep playing even when nobody is seated. */
  stream?: boolean;
}

/** One person's match. Everything a bot was on the other end of is kept apart. */
export interface RoundStats {
  wallet: string;
  kills: number;
  headshots: number;
  botKills: number;
  botHeadshots: number;
  deaths: number;
  medals: number;
  /** Kills made while sliding or in the air. */
  acrobatic: number;
  multi: number;
  powers: number;
  seconds: number;
  place: number;
  won: boolean;
}

export interface RoundReport {
  id: string;
  mode: ModeId;
  map: ArenaId;
  rated: boolean;
  /** People who took part, including any who left early. */
  people: number;
  players: RoundStats[];
}

const INPUT_CAPACITY = 16;
const RESPAWN_TICKS = Math.round(RESPAWN_TIME * SERVER_HZ);
const PROTECTION_SECONDS = 1.25;
const OVERTIME_SECONDS = 60;
const MULTI_MS = 4000;
const LONG_SHOT = 1000, CLUTCH = 15, SHUTDOWN = 5, EARSHOT = 640;
const REACH = PLAYER_RADIUS + 14, REACH_Y = 44;
const POWER_SECONDS = 8;
/** Seconds until each comes back. The two that win fights also start late, so
 * nobody gets one just for spawning closer. */
const FIRST: Record<PowerKind, number> = { health: 0, armor: 0, speed: 0, double: 20, rail: 20 };
/** Past the longest real timer, so clients leave the spot empty. */
const NEVER = 63.75;

const blank = (wallet: string): RoundStats => ({
  wallet, kills: 0, headshots: 0, botKills: 0, botHeadshots: 0, deaths: 0, medals: 0, acrobatic: 0, multi: 0,
  powers: 0, seconds: 0, place: 0, won: false,
});

class Seat implements Target, Body {
  readonly player = new Player();
  readonly history = new PoseHistory();
  readonly id: number;
  readonly name: string;
  readonly wallet: string;
  readonly outfit: Outfit;
  readonly level: number;
  readonly brain: BotBrain | null;
  /** Carried from the next spawn onward. */
  primary: WeaponId;
  secondary: WeaponId;
  team: TeamId;
  life = 0;
  connected = true;
  expires = 0;
  /** A bot on its way out. It goes when it next dies, or shortly after. */
  leaving = false;
  rtt = 0;
  ack = 0;
  respawnAt = 0;
  score = 0;
  streak = 0;
  multi = 0;
  lastKill = -Infinity;
  shotKills = 0;
  nemesis = -1;
  tally: RoundStats;
  private lastSeq = 0;
  private lastTick = -Infinity;
  private readonly held = emptyInput();
  private readonly queue = Array.from({ length: INPUT_CAPACITY }, emptyInput);
  private read = 0;
  private write = 0;

  constructor(id: number, who: Identity, team: TeamId, primary: WeaponId, secondary: WeaponId, brain: BotBrain | null = null) {
    this.id = id;
    this.name = who.callsign;
    this.wallet = who.wallet;
    this.outfit = who.outfit;
    this.level = who.level;
    this.team = team;
    this.brain = brain;
    this.primary = PRIMARY_IDS.includes(primary) ? primary : 'rifle';
    this.secondary = SECONDARY_IDS.includes(secondary) ? secondary : 'pistol';
    this.tally = blank(who.wallet);
  }

  get bot(): boolean { return this.brain !== null; }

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
    if (this.brain) return this.brain.cmd;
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

/** One room's match. No database, socket or real-time timer inside this class:
 * tests advance the same 60 Hz clock. */
export class ArenaSim implements BotView {
  readonly mode: ModeRules;
  readonly modeId: ModeId;
  readonly rated: boolean;
  readonly seats: number;
  readonly bodies: (Seat | null)[] = Array(SEATS).fill(null);
  map: ArenaMap;
  phase: ArenaPhase = 'warmup';
  revision = 0;
  onEvent: (event: CombatEvent) => void = () => {};
  onResult: (report: RoundReport) => void = () => {};
  private readonly rules: SimRules;
  private readonly seconds: number;
  private readonly step = new ArenaStep();
  private readonly combat: ArenaCombat;
  private readonly frame = emptySnapshot();
  private readonly own = emptySelf();
  /** Results of people who left mid-match, kept in case they come back. */
  private readonly departed = new Map<string, RoundStats>();
  private readonly powers: { spot: PowerSpot; readyAt: number }[] = [];
  private epoch = 0;
  private remaining = 0;
  private substeps = 0;
  private tickNo = 0;
  private round = 0;
  private now = 0;
  private emerald = 0;
  private crimson = 0;
  private bloodied = false;
  private over = false;
  private overtime = false;
  private rotation = 0;
  private bots = 0;
  private shooter!: Seat;

  constructor(rules: SimRules) {
    this.rules = rules;
    this.modeId = rules.mode;
    this.mode = MODES[rules.mode];
    this.rated = rules.mode === 'ranked';
    this.seats = Math.max(2, Math.min(this.mode.seats, rules.seats ?? this.mode.seats));
    this.seconds = rules.seconds ?? this.mode.seconds;
    this.combat = new ArenaCombat(this.mode.teams);
    this.map = loadMap(rules.map ?? this.mode.maps[0]!);
    this.setPowers();
  }

  get phaseTime(): number { return this.remaining / SERVER_HZ; }
  /** Shots count. While a ranked player waits, that includes sparring with a bot. */
  get fighting(): boolean { return this.phase === 'live' || this.phase === 'warmup' && this.rated && this.count(true) > 0; }
  get humans(): number { return this.count(false); }
  get botCount(): number { return this.count(true); }
  get stream(): boolean { return !!this.rules.stream; }
  /** Start a stream room with nobody seated. */
  prime(): void { this.settle(); }

  hostile(a: Body, b: Body): boolean { return this.combat.hostile(a, b); }
  ready(power: number): boolean { return this.tickNo >= (this.powers[power]?.readyAt ?? Infinity); }

  private count(bots: boolean, team?: TeamId, online = false): number {
    let n = 0;
    for (const s of this.bodies) if (s && s.bot === bots && !s.leaving && (!team || s.team === team) && (!online || s.connected)) n++;
    return n;
  }

  roster(): LobbyPlayer[] {
    const roster: LobbyPlayer[] = [];
    for (const s of this.bodies) if (s) {
      const { id, name, team, outfit, level, bot } = s;
      roster.push({ id, name, team, outfit, level, bot });
    }
    return roster;
  }

  slotOf(wallet: string): number {
    return this.bodies.findIndex(s => s?.wallet === wallet);
  }

  /** A person always outranks a bot for a seat. */
  hasRoom(): boolean { return this.humans < this.seats; }

  join(who: Identity, primary: WeaponId, secondary: WeaponId): number {
    const existing = this.bodies[this.slotOf(who.wallet)];
    if (existing) {
      existing.connected = true;
      existing.expires = 0;
      existing.primary = PRIMARY_IDS.includes(primary) ? primary : existing.primary;
      existing.resetInput();
      this.revision++;
      this.settle();
      return existing.id;
    }
    const gold = this.count(false, 'emerald'), red = this.count(false, 'crimson');
    const behind = this.emerald <= this.crimson ? 'emerald' : 'crimson';
    const team = !this.mode.teams || gold < red ? 'emerald' : red < gold ? 'crimson' : this.phase === 'live' ? behind : 'emerald';
    const id = this.openSeat(team);
    if (id < 0) return -1;
    const s = this.bodies[id] = new Seat(id, who, team, primary, secondary);
    this.spawn(s, this.phase === 'live');
    this.revision++;
    // Somebody real turned up for a duel against a bot: bank it and start fresh.
    if (this.seats === 2 && this.phase === 'live' && this.humans === 2) {
      this.report(null);
      this.phase = 'warmup';
    }
    this.settle();
    return id;
  }

  private openSeat(team: TeamId): number {
    for (let i = 0; i < this.seats; i++) if (!this.bodies[i]) return i;
    let best: Seat | undefined;
    const worth = (s: Seat) => (s.team === team ? 4 : 0) + (s.leaving ? 2 : 0) + (s.player.alive ? 0 : 1);
    for (const s of this.bodies) if (s?.bot && (!best || worth(s) > worth(best))) best = s;
    if (!best) return -1;
    this.bodies[best.id] = null;
    return best.id;
  }

  disconnect(id: number, now: number): void {
    const s = this.bodies[id];
    if (!s) return;
    s.connected = false;
    s.expires = now + RECONNECT_MS;
    s.resetInput();
    this.revision++;
    this.settle();
  }

  leave(id: number): void {
    const s = this.bodies[id];
    if (!s) return;
    if (this.phase === 'live') this.bank(s, false, 0);
    this.bodies[id] = null;
    this.revision++;
    if (!this.humans) {
      if (this.phase === 'live') this.report(null);
      if (!this.rules.stream) {
        this.clear();
        return;
      }
    }
    if (this.rated && this.phase === 'live') this.finish(this.bodies.find(other => other && !other.bot) ?? null);
    this.settle();
  }

  setInput(id: number, input: InputMsg): void { this.bodies[id]?.enqueue(input); }

  setRtt(id: number, ms: number): void {
    const s = this.bodies[id];
    if (s && Number.isFinite(ms)) s.rtt = Math.max(0, Math.min(ms, 200));
  }

  setLoadout(id: number, primary: WeaponId, secondary: WeaponId): void {
    const s = this.bodies[id];
    if (!s) return;
    if (PRIMARY_IDS.includes(primary)) s.primary = primary;
    if (SECONDARY_IDS.includes(secondary)) s.secondary = secondary;
    // Nobody is hurt by a swap before the first shot.
    if (this.phase === 'countdown' && s.player.alive && this.modeId !== 'gungame') s.player.applyLoadout(s.primary, s.secondary);
  }

  // --- Who is here -------------------------------------------------------

  private contested(online: boolean): boolean {
    const here = this.bodies.filter(s => s && !s.leaving && (!online || s.connected)) as Seat[];
    return this.mode.teams ? here.some(s => s.team === 'emerald') && here.some(s => s.team === 'crimson') : here.length > 1;
  }

  /** Runs after every change of population. */
  private settle(): void {
    if (this.phase === 'results') return;
    this.fill();
    if (this.phase === 'live') {
      if (!this.contested(false)) this.finish();
      return;
    }
    const online = this.count(false, undefined, true);
    const ready = this.rules.stream ? this.contested(true) : !!online && this.contested(true);
    if (this.rated ? online < 2 : !ready) {
      this.phase = 'warmup';
      this.remaining = 0;
      return;
    }
    if (this.phase === 'countdown') return;
    this.balance();
    this.fill();
    this.phase = 'countdown';
    this.remaining = COUNTDOWN_TIME * SERVER_HZ;
  }

  /** Bots take the empty seats, and give them up as people arrive. */
  private fill(): void {
    const people = this.humans;
    let want = 0;
    if (this.rated) want = people === 1 && this.phase !== 'live' ? 2 : 0;
    else if (this.rules.bots && (people || this.rules.stream)) want = Math.min(this.seats, this.seats === 2 ? 2 : this.map.crowd);
    if (this.mode.teams) for (const team of ['emerald', 'crimson'] as const) {
      this.staff(Math.max(0, Math.ceil(want / 2) - this.count(false, team)), team);
    } else this.staff(Math.max(0, want - people));
  }

  private staff(want: number, team?: TeamId): void {
    let have = this.count(true, team);
    for (const s of this.bodies) {
      if (have <= want) break;
      if (!s?.bot || s.leaving || team && s.team !== team) continue;
      have--;
      if (this.phase === 'live' && s.player.alive) { s.leaving = true; s.expires = this.now + 6000; }
      else { this.bodies[s.id] = null; this.revision++; }
    }
    while (have < want) {
      const id = this.bodies.findIndex((s, i) => !s && i < this.seats);
      if (id < 0) return;
      const { callsign, outfit, level, primary, secondary, skill } = recruit(new Set(this.bodies.map(s => s?.name ?? '')));
      const s = this.bodies[id] = new Seat(id, { wallet: `bot_${++this.bots}`, callsign, outfit, level }, team ?? 'emerald',
        primary, secondary, new BotBrain(skill));
      this.spawn(s, this.phase === 'live');
      this.revision++;
      have++;
    }
  }

  /** Only between rounds. No mid-fight swaps, not even when a player quits. */
  private balance(): void {
    if (!this.mode.teams) return;
    const people = this.bodies.filter((s): s is Seat => !!s && !s.bot).sort((a, b) => b.score - a.score);
    // Best with worst: gold, red, red, gold, gold, red…
    people.forEach((s, i) => { s.team = (i + 1 >> 1) % 2 ? 'crimson' : 'emerald'; });
    for (const s of this.bodies) if (s?.bot) this.bodies[s.id] = null;
    this.revision++;
  }

  private spawn(s: Seat, protect: boolean): void {
    const spots = this.mode.teams ? this.map[s.team] : this.map.solo;
    let best = spots[0]!, high = -Infinity;
    for (const spot of spots) {
      let score = Math.random() * 40, nearest = 900;
      for (const other of this.bodies) {
        if (!other || other === s || !other.player.alive) continue;
        const q = other.player, dist = Math.hypot(spot.x - q.pos.x, spot.z - q.pos.z);
        if (dist < 48 && Math.abs(spot.y - q.pos.y) < 72) score -= 10000;
        if (!this.hostile(s, other)) continue;
        nearest = Math.min(nearest, dist);
        if (protect && losClear(spot.x, spot.y + 64, spot.z, q.pos.x, q.pos.y + q.eye, q.pos.z, this.map.brushes)) score -= 1200;
      }
      score += nearest;
      if (score > high) { best = spot; high = score; }
    }
    const p = s.player;
    if (this.modeId !== 'gungame') p.applyLoadout(s.primary, s.secondary);
    p.spawn(best.x, best.y, best.z, this.map.brushes);
    if (this.modeId === 'gungame') p.carryOnly(GUN_LADDER[s.score] ?? 'knife');
    p.yaw = Math.atan2(best.x, best.z);
    p.spawnProtect = protect ? PROTECTION_SECONDS : 0;
    s.life = this.epoch = this.epoch % 0xffff + 1;
    s.ack = s.respawnAt = 0;
    s.streak = s.multi = 0;
    s.resetInput();
    s.history.clear();
    s.history.push(this.now, p);
    s.brain?.spawn(s, this.now / 1000);
  }

  // --- The match ---------------------------------------------------------

  private setPowers(): void {
    this.powers.length = 0;
    for (const spot of this.map.powers) {
      const absent = spot.kind === 'rail' && this.modeId === 'gungame';
      this.powers.push({ spot, readyAt: absent ? Infinity : this.tickNo + FIRST[spot.kind] * SERVER_HZ });
    }
  }

  private start(): void {
    this.phase = 'live';
    this.round = this.round % 0xffff + 1;
    this.remaining = this.seconds * SERVER_HZ;
    this.emerald = this.crimson = 0;
    this.bloodied = this.over = this.overtime = false;
    this.departed.clear();
    this.setPowers();
    // Ignore old warm-up positions while assigning distinct starts.
    for (const s of this.bodies) if (s) {
      const p = s.player;
      p.alive = false;
      p.kills = p.deaths = p.headshots = p.damageDealt = 0;
      s.score = 0;
      s.nemesis = -1;
      s.tally = blank(s.wallet);
    }
    for (const s of this.bodies) if (s) this.spawn(s, false);
  }

  /** After the results: the next map, everybody back at their starts. */
  private next(): void {
    if (!this.rules.map) this.map = loadMap(this.mode.maps[++this.rotation % this.mode.maps.length]!);
    this.phase = 'warmup';
    this.remaining = 0;
    this.setPowers();
    this.settle();
    for (const s of this.bodies) if (s) this.spawn(s, false);
  }

  /** The server is stopping. Bank what everybody has so far. */
  close(): void {
    if (this.phase === 'live') this.report(null);
    this.clear();
  }

  private clear(): void {
    this.bodies.fill(null);
    this.phase = 'warmup';
    this.emerald = this.crimson = this.remaining = 0;
    this.departed.clear();
    this.revision++;
  }

  private bank(s: Seat, won: boolean, place: number): void {
    if (s.bot) return;
    const t = s.tally, old = this.departed.get(s.wallet);
    t.deaths = s.player.deaths;
    t.won = won;
    t.place = place;
    if (old) {
      for (const key of ['kills', 'headshots', 'botKills', 'botHeadshots', 'deaths', 'medals', 'acrobatic', 'powers', 'seconds'] as const) t[key] += old[key];
      t.multi = Math.max(t.multi, old.multi);
    }
    this.departed.set(s.wallet, { ...t });
  }

  private standing(a: Seat, b: Seat): number {
    return b.score - a.score || a.player.deaths - b.player.deaths || a.id - b.id;
  }

  /** `forced` names a winner outright, as when an opponent walks out. */
  private finish(forced?: Seat | null): void {
    const here = this.bodies.filter((s): s is Seat => !!s).sort(this.standing);
    let winners: Seat[] = [];
    if (forced) winners = [forced];
    else if (this.mode.teams) {
      const side = this.emerald === this.crimson ? null : this.emerald > this.crimson ? 'emerald' : 'crimson';
      winners = here.filter(s => s.team === side);
    } else if (here[0] && here[0].score > (here[1]?.score ?? -1)) winners = [here[0]];
    this.phase = 'results';
    this.remaining = ROUND_END_TIME * SERVER_HZ;
    here.forEach((s, i) => this.bank(s, winners.includes(s), i + 1));
    this.report(here);
  }

  private report(finished: Seat[] | null): void {
    if (!finished) for (const s of this.bodies) if (s) this.bank(s, false, 0);
    const players = [...this.departed.values()];
    this.departed.clear();
    if (players.length) {
      this.onResult({ id: randomUUID(), mode: this.modeId, map: this.map.id, rated: this.rated, people: players.length, players });
    }
  }

  private credit(s: Seat, v: Seat, e: CombatEvent): void {
    s.streak++;
    s.multi = this.now - s.lastKill < MULTI_MS ? s.multi + 1 : 1;
    s.lastKill = this.now;
    const p = s.player, q = v.player;
    let medals = 0;
    if (!this.bloodied && this.phase === 'live') { this.bloodied = true; medals |= medalBit('first'); }
    if (e.headshot) medals |= medalBit('head');
    if (e.weapon === 'knife') medals |= medalBit('blade');
    if (Math.hypot(p.pos.x - q.pos.x, p.pos.z - q.pos.z) >= LONG_SHOT) medals |= medalBit('long');
    if (p.slide > 0) medals |= medalBit('slide');
    else if (!p.onGround) medals |= medalBit('air');
    if (s.nemesis === v.id) { medals |= medalBit('revenge'); s.nemesis = -1; }
    if (v.streak >= SHUTDOWN) medals |= medalBit('shutdown');
    if (++s.shotKills > 1) medals |= medalBit('collateral');
    if (p.health <= CLUTCH) medals |= medalBit('clutch');
    v.nemesis = s.id;
    v.streak = v.multi = 0;
    e.medals = medals;
    e.multi = s.multi;
    e.streak = s.streak;
    if (this.phase !== 'live') return;
    const t = s.tally;
    if (v.bot) { t.botKills++; if (e.headshot) t.botHeadshots++; }
    else {
      t.kills++;
      if (e.headshot) t.headshots++;
      if (p.slide > 0 || !p.onGround) t.acrobatic++;
      for (let bits = medals; bits; bits &= bits - 1) t.medals++;
      t.multi = Math.max(t.multi, s.multi);
    }
    s.score++;
    if (this.mode.teams) this[s.team]++;
    if (this.modeId === 'gungame') {
      if (e.weapon === 'knife') v.score = Math.max(0, v.score - 1);
      const gun = GUN_LADDER[s.score];
      if (gun) p.carryOnly(gun);
    }
    if (this.overtime || this.mode.goal && s.score >= this.mode.goal) this.over = true;
  }

  private readonly resolve = (e: CombatEvent, v: Seat | null): void => {
    const s = this.shooter, at = s.player.pos, now = this.now / 1000;
    if (!e.continuation) {
      s.shotKills = 0;
      if (!s.player.def.suppressed && e.weapon !== 'knife') for (const other of this.bodies) {
        if (!other?.brain || !other.player.alive || !this.hostile(s, other)) continue;
        if (Math.hypot(other.player.pos.x - at.x, other.player.pos.z - at.z) < EARSHOT) other.brain.alert(at.x, at.y, at.z, now, false);
      }
    }
    if (v) s.brain?.landed(now);
    if (v && e.killed) this.credit(s, v, e);
    else v?.brain?.alert(at.x, at.y, at.z, now, true);
    this.onEvent(e);
  };

  private collect(): void {
    for (const power of this.powers) {
      if (this.tickNo < power.readyAt) continue;
      const { x, y, z, kind } = power.spot;
      for (const s of this.bodies) {
        if (!s?.player.alive || !s.connected) continue;
        const { pos } = s.player;
        if (Math.abs(pos.y - y) > REACH_Y || Math.hypot(pos.x - x, pos.z - z) > REACH || !this.grant(s.player, kind)) continue;
        power.readyAt = this.tickNo + POWER_RETURN[kind] * SERVER_HZ;
        if (this.phase === 'live') s.tally.powers++;
        break;
      }
    }
  }

  private grant(p: Player, kind: PowerKind): boolean {
    switch (kind) {
      case 'health':
        if (p.health >= p.maxHealth) return false;
        p.heal(50);
        return true;
      case 'armor':
        if (p.armor >= 100) return false;
        p.armor = Math.min(100, p.armor + 50);
        return true;
      case 'speed': p.speedy = POWER_SECONDS; return true;
      case 'double': p.double = POWER_SECONDS; return true;
      case 'rail': p.borrow('rail', RAIL_ROUNDS); return true;
    }
  }

  tick(now: number): void {
    this.tickNo++;
    this.now = now;
    for (const s of this.bodies) {
      if (!s) continue;
      if (!s.connected && now >= s.expires) this.leave(s.id);
      else if (s.leaving && (!s.player.alive || now >= s.expires)) { this.bodies[s.id] = null; this.revision++; }
    }
    if (this.phase === 'results') {
      if (--this.remaining <= 0) this.next();
      return;
    }
    if (this.phase === 'countdown' && --this.remaining <= 0) { this.start(); return; }
    const fighting = this.fighting, moving = this.phase !== 'countdown';
    for (const s of this.bodies) {
      if (!s) continue;
      if (s.player.alive) { if (moving) s.brain?.tick(this, s, now / 1000, 1 / SERVER_HZ); continue; }
      if (!s.respawnAt) s.respawnAt = this.tickNo + RESPAWN_TICKS - 1;
      s.player.respawn = (s.respawnAt - this.tickNo) / SERVER_HZ;
      if (this.tickNo >= s.respawnAt) this.spawn(s, true);
    }

    // Exactly 128 movement microsteps per second inside the 60 Hz room tick.
    // Receiving more packets never creates simulation time.
    this.substeps += TICK_RATE;
    while (this.substeps >= SERVER_HZ && !this.over) {
      this.substeps -= SERVER_HZ;
      const time = now / 1000 - Math.floor(this.substeps / SERVER_HZ) * TICK_DT;
      for (const s of this.bodies) {
        if (!s?.player.alive || !s.connected) continue;
        const cmd = s.next(this.tickNo);
        if (!this.step.run(s.player, cmd, this.map, time, moving, fighting)) continue;
        this.shooter = s;
        this.combat.fire(s, this.bodies, cmd, this.step, this.map.brushes, now, this.round, this.resolve);
        if (this.over) break;
      }
    }
    for (const s of this.bodies) if (s?.player.alive) {
      s.history.push(now, s.player);
      if (this.phase === 'live') s.tally.seconds += 1 / SERVER_HZ;
      // One gun to win the rung with, so it never runs dry.
      if (this.modeId === 'gungame' && s.player.state.reserve < s.player.def.magSize) s.player.state.reserve = s.player.def.reserve;
    }
    if (fighting) this.collect();
    if (this.phase !== 'live') return;
    if (this.over) { this.finish(); return; }
    if (--this.remaining > 0) return;
    this.remaining = 0;
    if (!this.mode.teams && !this.overtime && this.tied()) {
      this.overtime = true;
      this.remaining = OVERTIME_SECONDS * SERVER_HZ;
    } else this.finish();
  }

  private tied(): boolean {
    const [a, b] = this.bodies.filter((s): s is Seat => !!s).sort(this.standing);
    return !!a && !!b && a.score === b.score;
  }

  /** Shared by the whole room. Pair it with `self` for each recipient. */
  snapshot(): SnapshotMsg {
    const frame = this.frame;
    frame.t = this.now;
    frame.tick = this.tickNo;
    frame.round = this.round;
    frame.arena = this.map.id;
    frame.mode = this.modeId;
    frame.phase = this.phase;
    frame.phaseTime = this.phaseTime;
    frame.combat = this.fighting;
    frame.overtime = this.overtime;
    frame.scoreEmerald = this.emerald;
    frame.scoreCrimson = this.crimson;
    frame.powers.length = this.powers.length;
    this.powers.forEach(({ readyAt }, i) => {
      frame.powers[i] = readyAt === Infinity ? NEVER : Math.max(0, readyAt - this.tickNo) / SERVER_HZ;
    });
    let humans = 0, occupied = 0;
    for (const f of frame.fighters) {
      const s = this.bodies[f.id];
      f.active = !!s;
      if (!s) continue;
      occupied++;
      if (!s.bot && s.connected) humans++;
      const p = s.player;
      f.life = s.life; f.connected = s.connected; f.team = s.team; f.score = s.score;
      f.x = p.pos.x; f.y = p.pos.y; f.z = p.pos.z;
      f.vx = p.vel.x; f.vy = p.vel.y; f.vz = p.vel.z;
      f.yaw = p.yaw; f.pitch = p.pitch; f.height = p.height; f.ads = p.ads;
      f.health = p.health; f.alive = p.alive; f.onGround = p.onGround; f.sliding = p.slide > 0;
      f.speedy = p.speedy > 0; f.double = p.double > 0; f.weapon = p.weapon;
      f.respawn = p.respawn; f.spawnProtect = p.spawnProtect;
      f.kills = p.kills; f.deaths = p.deaths; f.headshots = p.headshots;
    }
    frame.humans = humans;
    frame.occupied = occupied;
    frame.self = null;
    return frame;
  }

  /** Reused between calls: encode it before asking for the next one. */
  self(id: number): SelfSnap | null {
    const s = this.bodies[id];
    if (!s) return null;
    capturePlayer(this.own, s.player);
    this.own.slot = id;
    this.own.life = s.life;
    this.own.ack = s.ack;
    return this.own;
  }
}
