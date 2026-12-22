import { Bot, type EnemyRef } from '../../src/game/bots.ts';
import { makeRayHit, raycastWorld } from '../../src/game/collision.ts';
import { LOBBY_COUNTDOWN, LOBBY_MIN_PLAYERS, MATCH_TIME, SCORE_TO_WIN, STAND_EYE } from '../../src/game/constants.ts';

const SERVER_DT = 1 / 40;
import { makeActorHit, raycastActor } from '../../src/game/hitboxes.ts';
import { buildBrushes, buildWaypoints, teamSpawns } from '../../src/game/map.ts';
import { lookDir, randSpread } from '../../src/game/math.ts';
import { Player } from '../../src/game/player.ts';
import type { TeamId, WeaponId } from '../../src/game/types.ts';
import { hitMultiplier, weaponSpread, WEAPONS } from '../../src/game/weapons.ts';
import {
  type Cosmetics,
  type FighterSnap,
  type GameEvent,
  type InputMsg,
  type LobbyPlayer,
  type SnapshotMsg,
} from '../../src/net/protocol.ts';
import { addStats } from './db.ts';

const _dir = { x: 0, y: 0, z: 0 };
const _spread = { x: 0, y: 0, z: 0 };
const _forward = { x: 0, y: 0, z: 0 };
const _right = { x: 0, y: 0, z: 0 };
const _world = makeRayHit();
const _actor = makeActorHit();

interface HumanSlot {
  wallet: string;
  name: string;
  cosmetics: Cosmetics;
  primary: WeaponId;
  secondary: WeaponId;
  player: Player;
  input: InputMsg;
  prevFire: boolean;
  kills: number;
  deaths: number;
  headshots: number;
}

interface Slot {
  id: number;
  team: TeamId;
  bot: Bot | null;
  human: HumanSlot | null;
}

export class ArenaSim {
  readonly brushes = buildBrushes();
  readonly nav = buildWaypoints();
  phase: 'lobby' | 'countdown' | 'live' | 'match' = 'lobby';
  phaseTime = 0;
  scoreEmerald = 0;
  scoreCrimson = 0;
  private slots: Slot[] = [];
  private events: GameEvent[] = [];
  private matchReset = 0;
  queue: string[] = [];

  constructor() {
    for (let i = 0; i < 6; i++) {
      this.slots.push({
        id: i,
        team: i < 3 ? 'emerald' : 'crimson',
        bot: null,
        human: null,
      });
    }
  }

  humans(): number {
    return this.slots.filter((s) => s.human).length;
  }

  join(wallet: string, name: string, cosmetics: Cosmetics, primary: WeaponId, secondary: WeaponId): { slot: number; queued: boolean } {
    const existing = this.slots.find((s) => s.human?.wallet === wallet);
    if (existing?.human) {
      if (this.phase === 'lobby' || this.phase === 'countdown') {
        existing.human.cosmetics = cosmetics;
        existing.human.primary = primary;
        existing.human.secondary = secondary;
        existing.human.player.applyLoadout(primary, secondary, 0x00e676);
      }
      return { slot: existing.id, queued: false };
    }
    if (this.humans() >= 6) {
      if (!this.queue.includes(wallet)) this.queue.push(wallet);
      return { slot: -1, queued: true };
    }
    const emeraldHumans = this.slots.filter((s) => s.team === 'emerald' && s.human).length;
    const crimsonHumans = this.slots.filter((s) => s.team === 'crimson' && s.human).length;
    const team: TeamId = emeraldHumans <= crimsonHumans ? 'emerald' : 'crimson';
    const slot = this.slots.find((s) => s.team === team && !s.human) ?? this.slots.find((s) => !s.human);
    if (!slot) {
      if (!this.queue.includes(wallet)) this.queue.push(wallet);
      return { slot: -1, queued: true };
    }
    this.queue = this.queue.filter((w) => w !== wallet);
    const player = new Player();
    player.applyLoadout(primary, secondary, 0x00e676);
    if (this.phase === 'live') this.spawnHuman(player, slot);
    slot.bot = null;
    slot.human = {
      wallet,
      name,
      cosmetics,
      primary,
      secondary,
      player,
      input: emptyInput(),
      prevFire: false,
      kills: 0,
      deaths: 0,
      headshots: 0,
    };
    if (this.phase === 'lobby' || this.phase === 'countdown') {
      if (this.humans() >= 6) this.startLive();
      else if (this.humans() >= LOBBY_MIN_PLAYERS) {
        this.phase = 'countdown';
        this.phaseTime = LOBBY_COUNTDOWN;
      }
    }
    return { slot: slot.id, queued: false };
  }

  leave(wallet: string): void {
    this.queue = this.queue.filter((w) => w !== wallet);
    const slot = this.slots.find((s) => s.human?.wallet === wallet);
    if (!slot) return;
    slot.human = null;
    slot.bot = null;
    if (this.humans() === 0) {
      this.phase = 'lobby';
      this.phaseTime = 0;
      this.scoreEmerald = 0;
      this.scoreCrimson = 0;
    } else if ((this.phase === 'lobby' || this.phase === 'countdown') && this.humans() < LOBBY_MIN_PLAYERS) {
      this.phase = 'lobby';
      this.phaseTime = 0;
    }
  }

  setInput(wallet: string, input: InputMsg): void {
    const slot = this.slots.find((s) => s.human?.wallet === wallet);
    if (!slot?.human) return;
    const prev = slot.human.input;
    slot.human.input = {
      ...input,
      reload: input.reload || prev.reload,
      slot: input.slot || prev.slot,
    };
  }

  tick(): void {
    if (this.phase === 'match') {
      this.matchReset -= SERVER_DT;
      if (this.matchReset <= 0) this.resetMatch();
      return;
    }
    if (this.phase === 'lobby' || this.phase === 'countdown') {
      this.tickLobby();
      return;
    }
    this.phaseTime -= SERVER_DT;
    for (const slot of this.slots) {
      if (slot.human) this.tickHuman(slot);
    }
    if (this.scoreEmerald >= SCORE_TO_WIN || this.scoreCrimson >= SCORE_TO_WIN || this.phaseTime <= 0) {
      this.endMatch();
    }
  }

  teamOf(wallet: string): TeamId | null {
    return this.slots.find((s) => s.human?.wallet === wallet)?.team ?? null;
  }

  lobbyRoster(): LobbyPlayer[] {
    return this.slots
      .filter((slot) => slot.human)
      .map((slot) => ({
        slot: slot.id,
        name: slot.human!.name,
        team: slot.team,
        cosmetics: slot.human!.cosmetics,
        primary: slot.human!.primary,
      }));
  }

  private tickLobby(): void {
    if (this.humans() < LOBBY_MIN_PLAYERS) {
      this.phase = 'lobby';
      this.phaseTime = 0;
      return;
    }
    if (this.humans() >= 6) {
      this.startLive();
      return;
    }
    if (this.phase === 'lobby') {
      this.phase = 'countdown';
      this.phaseTime = LOBBY_COUNTDOWN;
      return;
    }
    this.phaseTime -= SERVER_DT;
    if (this.phaseTime <= 0) this.startLive();
  }

  private startLive(): void {
    this.phase = 'live';
    this.phaseTime = MATCH_TIME;
    this.scoreEmerald = 0;
    this.scoreCrimson = 0;
    for (const slot of this.slots) {
      if (!slot.human) continue;
      slot.human.kills = 0;
      slot.human.deaths = 0;
      slot.human.headshots = 0;
      slot.human.player.applyLoadout(slot.human.primary, slot.human.secondary, 0x00e676);
      this.spawnHuman(slot.human.player, slot);
    }
  }

  snapshot(online: number): SnapshotMsg {
    const events = this.events;
    this.events = [];
    return {
      type: 'snapshot',
      t: Date.now(),
      phase: this.phase,
      phaseTime: Math.max(0, this.phaseTime),
      scoreEmerald: this.scoreEmerald,
      scoreCrimson: this.scoreCrimson,
      online,
      humans: this.humans(),
      queue: this.queue.length,
      fighters: this.slots.filter((slot) => slot.human).map((slot) => this.snapSlot(slot)),
      lobby: this.lobbyRoster(),
      events,
    };
  }

  private tickHuman(slot: Slot): void {
    const human = slot.human!;
    const p = human.player;
    const input = human.input;
    if (!p.alive) {
      p.deathTime += SERVER_DT;
      p.respawn -= SERVER_DT;
      if (p.respawn <= 0) this.spawnHuman(p, slot);
      return;
    }
    p.yaw = input.yaw;
    p.pitch = input.pitch;
    p.ads = input.ads && p.weapon !== 'knife' ? 1 : 0;
    if (input.slot === 1 && human.primary) p.switchTo(human.primary);
    if (input.slot === 2) p.switchTo(human.secondary);
    if (input.slot === 3) p.switchTo('knife');
    if (input.reload) p.reloadQueued = true;
    if (p.reloadQueued) p.tryReload();
    p.tickMove(SERVER_DT, input.mx, input.mz, input.walk, input.crouch, input.jump, this.brushes, _forward, _right, !!input.mobile, 1);
    p.tickWeapons(SERVER_DT, Date.now() / 1000);
    const pressed = input.fire && !human.prevFire;
    human.prevFire = input.fire;
    this.tryHumanFire(slot, pressed);
    human.input.reload = false;
    human.input.slot = 0;
  }

  private tryHumanFire(slot: Slot, pressed: boolean): void {
    const human = slot.human!;
    const p = human.player;
    const def = p.def;
    const st = p.state;
    if (p.switchTimer > 0 || st.reload > 0) return;
    const want = def.automatic ? human.input.fire : pressed;
    if (!want || st.cooldown > 0) return;
    if (def.id !== 'knife' && st.mag <= 0) {
      p.reloadQueued = true;
      p.tryReload();
      return;
    }
    p.spawnProtect = 0;
    if (def.id !== 'knife') st.mag -= 1;
    st.cooldown = def.fireInterval;
    st.lastFire = Date.now() / 1000;
    const pattern = def.pattern[Math.min(st.sprayIndex, def.pattern.length - 1)]!;
    st.sprayIndex += 1;
    p.punchP += pattern.p * def.punchScale * 0.012;
    p.punchY += pattern.y * def.punchScale * 0.012;
    lookDir(p.yaw + p.punchY, p.pitch + p.punchP, _dir);
    const spread = weaponSpread(def, p.speed, def.maxSpeed, p.onGround, p.crouching, st.sprayIndex) * (1 - p.ads * 0.42);
    if (spread > 0) {
      randSpread(spread, _spread);
      _dir.x += _spread.x;
      _dir.y += _spread.y;
      const inv = 1 / Math.hypot(_dir.x, _dir.y, _dir.z);
      _dir.x *= inv;
      _dir.y *= inv;
      _dir.z *= inv;
    }
    this.resolveShot(slot.id, p.pos.x, p.pos.y + p.eye, p.pos.z, _dir.x, _dir.y, _dir.z, def.damage, def.name, def.id === 'knife');
  }

  private resolveShot(attackerId: number, ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, damage: number, weaponName: string, melee: boolean): void {
    const attacker = this.slots[attackerId]!;
    const team = attacker.team;
    const range = melee ? 78 : 8192;
    const world = raycastWorld(ox, oy, oz, dx, dy, dz, range, this.brushes, _world);
    let best = world ? _world.dist : range;
    let victim: Slot | null = null;
    let group = _actor.group;
    for (const slot of this.slots) {
      if (slot.team === team) continue;
      const target = this.actorOf(slot);
      if (!target || !target.alive) continue;
      if (raycastActor(ox, oy, oz, dx, dy, dz, best, slot.id, target.x, target.y, target.z, target.height, _actor)) {
        best = _actor.dist;
        victim = slot;
        group = _actor.group;
      }
    }
    const tx = victim ? _actor.px : world ? _world.px : ox + dx * 800;
    const ty = victim ? _actor.py : world ? _world.py : oy + dy * 800;
    const tz = victim ? _actor.pz : world ? _world.pz : oz + dz * 800;
    this.events.push({ kind: 'shot', id: attackerId, ox, oy, oz, tx, ty, tz, weapon: this.weaponOf(attacker) });
    if (!victim) return;
    const dmg = damage * hitMultiplier(group);
    const killed = this.hurt(victim, dmg, ox, oz);
    this.events.push({ kind: 'hit', attacker: attackerId, victim: victim.id, damage: dmg, headshot: group === 'head', killed });
    this.addKillCredit(attacker, dmg, group === 'head', killed);
    if (killed) {
      if (team === 'emerald') this.scoreEmerald += 1;
      else this.scoreCrimson += 1;
      this.events.push({
        kind: 'kill',
        killer: this.nameOf(attacker),
        victim: this.nameOf(victim),
        weapon: weaponName,
        headshot: group === 'head',
      });
    }
  }

  private hurt(slot: Slot, dmg: number, fromX: number, fromZ: number): boolean {
    if (slot.human) {
      const killed = slot.human.player.applyDamage(dmg, fromX, fromZ);
      if (killed) {
        slot.human.deaths += 1;
        addStats(slot.human.wallet, { deaths: 1 });
      }
      return killed;
    }
    return slot.bot!.applyDamage(dmg, slot.bot!.pos.x - fromX, slot.bot!.pos.z - fromZ);
  }

  private addKillCredit(slot: Slot, dmg: number, headshot: boolean, killed: boolean): void {
    if (slot.human) {
      slot.human.player.damageDealt += dmg;
      if (killed) {
        slot.human.kills += 1;
        slot.human.player.kills += 1;
        if (headshot) {
          slot.human.headshots += 1;
          slot.human.player.headshots += 1;
        }
        addStats(slot.human.wallet, { liquidations: 1, headshots: headshot ? 1 : 0 });
      }
    } else if (slot.bot && killed) {
      slot.bot.kills += 1;
      if (headshot) slot.bot.headshots += 1;
    }
  }

  private spawnHuman(player: Player, slot: Slot): void {
    const spots = teamSpawns(slot.team);
    const s = spots[slot.id % 3]!;
    player.spawn(s.x, s.y, s.z, this.brushes);
    player.yaw = slot.team === 'emerald' ? Math.PI : 0;
  }

  private endMatch(): void {
    this.phase = 'match';
    this.matchReset = 6;
    const winner: TeamId | null = this.scoreEmerald === this.scoreCrimson ? null : this.scoreEmerald > this.scoreCrimson ? 'emerald' : 'crimson';
    for (const slot of this.slots) {
      if (!slot.human) continue;
      addStats(slot.human.wallet, { matches: 1, wins: winner && slot.team === winner ? 1 : 0 });
    }
  }

  private resetMatch(): void {
    this.phase = 'lobby';
    this.phaseTime = 0;
    this.scoreEmerald = 0;
    this.scoreCrimson = 0;
    for (const slot of this.slots) {
      if (!slot.human) continue;
      slot.human.kills = 0;
      slot.human.deaths = 0;
      slot.human.headshots = 0;
    }
  }

  private enemiesFor(team: TeamId, selfId: number): EnemyRef[] {
    const out: EnemyRef[] = [];
    for (const slot of this.slots) {
      if (slot.id === selfId || slot.team === team) continue;
      const actor = this.actorOf(slot);
      if (!actor) continue;
      out.push({
        id: slot.human ? 100 + slot.id : slot.id,
        kind: slot.human ? 'player' : 'bot',
        x: actor.x,
        y: actor.y,
        z: actor.z,
        eye: actor.eye,
        height: actor.height,
        alive: actor.alive,
      });
    }
    return out;
  }

  private botList(): Bot[] {
    return this.slots.map((s) => s.bot).filter((b): b is Bot => !!b);
  }

  private actorOf(slot: Slot): { x: number; y: number; z: number; height: number; eye: number; alive: boolean } | null {
    if (slot.human) {
      const p = slot.human.player;
      return { x: p.pos.x, y: p.pos.y, z: p.pos.z, height: p.height, eye: p.eye, alive: p.alive };
    }
    if (slot.bot) return { x: slot.bot.pos.x, y: slot.bot.pos.y, z: slot.bot.pos.z, height: slot.bot.height, eye: STAND_EYE, alive: slot.bot.alive };
    return null;
  }

  private nameOf(slot: Slot): string {
    return slot.human?.name ?? slot.bot?.name ?? `SLOT-${slot.id}`;
  }

  private weaponOf(slot: Slot): WeaponId {
    return slot.human?.player.weapon ?? slot.bot?.weapon ?? 'rifle';
  }

  private snapSlot(slot: Slot): FighterSnap {
    if (slot.human) {
      const p = slot.human.player;
      return {
        id: slot.id,
        kind: 'human',
        name: slot.human.name,
        team: slot.team,
        x: p.pos.x,
        y: p.pos.y,
        z: p.pos.z,
        yaw: p.yaw,
        pitch: p.pitch,
        vx: p.vel.x,
        vy: p.vel.y,
        vz: p.vel.z,
        health: p.health,
        armor: p.armor,
        alive: p.alive,
        onGround: p.onGround,
        crouching: p.crouching,
        weapon: p.weapon,
        mag: p.state.mag,
        reserve: p.state.reserve,
        reload: p.state.reload,
        height: p.height,
        eye: p.eye,
        kills: slot.human.kills,
        deaths: slot.human.deaths,
        headshots: slot.human.headshots,
        cosmetics: slot.human.cosmetics,
      };
    }
    throw new Error('PVP snapshot requires a human slot');
  }
}

function emptyInput(): InputMsg {
  return { type: 'input', seq: 0, mx: 0, mz: 0, yaw: 0, pitch: 0, fire: false, ads: false, jump: false, crouch: false, reload: false, walk: false, slot: 0, mobile: false };
}
