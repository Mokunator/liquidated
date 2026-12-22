import { Bot, type EnemyRef } from '../../src/game/entities/bots.ts';
import { makeRayHit, raycastWorld } from '../../src/game/engine/collision.ts';
import { LOBBY_COUNTDOWN, LOBBY_MIN_PLAYERS, STAND_EYE } from '../../src/game/constants.ts';
import { killReward } from '../../src/game/weapons/economy.ts';
import { makeActorHit, raycastActor } from '../../src/game/entities/hitboxes.ts';
import { inBuyZone, MatchClock, type RoundTally } from '../../src/game/engine/match.ts';
import { buildBrushes, buildWaypoints, teamSpawns } from '../../src/game/maps/map.ts';
import { lookDir, randSpread } from '../../src/game/engine/math.ts';
import { Player } from '../../src/game/entities/player.ts';
import type { TeamId, WeaponId } from '../../src/game/types.ts';
import { hitMultiplier, weaponSpread, WEAPONS } from '../../src/game/weapons/weapons.ts';
import {
  type Cosmetics,
  type FighterSnap,
  type GameEvent,
  type InputMsg,
  type LobbyPlayer,
  type SnapshotMsg,
} from '../../src/net/protocol.ts';
import { addStats } from './db.ts';

const SERVER_DT = 1 / 40;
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
  rttMs: number;
  poses: Pose[];
}

interface Pose {
  t: number;
  x: number;
  y: number;
  z: number;
  height: number;
  eye: number;
  alive: boolean;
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
  phase: SnapshotMsg['phase'] = 'lobby';
  phaseTime = 0;
  scoreEmerald = 0;
  scoreCrimson = 0;
  private clock = new MatchClock();
  private slots: Slot[] = [];
  private events: GameEvent[] = [];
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
      }
      return { slot: existing.id, queued: false };
    }
    if (this.matchLocked() || this.humans() >= 6) {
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
    player.pistolStart(0x00e676);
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
      rttMs: 40,
      poses: [],
    };
    this.rebalanceTeams();
    const seated = this.slots.find((s) => s.human?.wallet === wallet);
    if (this.phase === 'lobby' || this.phase === 'countdown') {
      if (this.humans() >= 6) this.startMatch();
      else if (this.humans() >= LOBBY_MIN_PLAYERS) {
        this.phase = 'countdown';
        this.phaseTime = LOBBY_COUNTDOWN;
      }
    }
    this.syncClockHud();
    return { slot: seated?.id ?? slot.id, queued: false };
  }

  slotOf(wallet: string): number {
    return this.slots.find((s) => s.human?.wallet === wallet)?.id ?? -1;
  }

  private matchLocked(): boolean {
    return this.phase === 'buy' || this.phase === 'live' || this.phase === 'round_end' || this.phase === 'match';
  }

  leave(wallet: string): void {
    this.queue = this.queue.filter((w) => w !== wallet);
    const slot = this.slots.find((s) => s.human?.wallet === wallet);
    if (!slot) return;
    slot.human = null;
    slot.bot = null;
    this.rebalanceTeams();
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
    if (typeof input.rttMs === 'number') slot.human.rttMs = Math.max(0, Math.min(150, input.rttMs));
  }

  buy(wallet: string, weapon: string): void {
    const slot = this.slots.find((s) => s.human?.wallet === wallet);
    if (!slot?.human || this.clock.phase !== 'buy') return;
    const id = weapon as WeaponId;
    if (!WEAPONS[id] || WEAPONS[id].slot === 3) return;
    const p = slot.human.player;
    if (!p.alive || !inBuyZone(slot.team, p.pos.z)) return;
    if (!p.buyWeapon(id)) return;
    slot.human.primary = p.primary ?? slot.human.primary;
    slot.human.secondary = p.secondary;
  }

  rematch(): void {
    if (this.phase !== 'match' || this.humans() <= 0) return;
    this.startMatch();
  }

  tick(): void {
    if (this.phase === 'lobby' || this.phase === 'countdown') {
      this.tickLobby();
      return;
    }
    if (this.phase === 'match') return;

    for (const slot of this.slots) {
      if (slot.human) this.tickHuman(slot);
    }

    const event = this.clock.tick(SERVER_DT, this.tally());
    this.syncClockHud();
    if (event === 'live') this.unlockLive();
    if (event === 'round_end') this.awardRound();
    if (event === 'next_buy') this.beginRoundBuy();
    if (event === 'match') this.finishMatch();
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
        primary: slot.human!.player.primary ?? slot.human!.primary,
      }));
  }

  private rebalanceTeams(): void {
    if (this.matchLocked()) return;
    const humans = this.slots.map((slot) => slot.human).filter((human): human is HumanSlot => !!human);
    for (const slot of this.slots) slot.human = null;
    humans.forEach((human, index) => {
      const team: TeamId = index % 2 === 0 ? 'emerald' : 'crimson';
      const slot = this.slots.find((s) => s.team === team && !s.human) ?? this.slots.find((s) => !s.human);
      if (slot) slot.human = human;
    });
  }

  private tickLobby(): void {
    if (this.humans() < LOBBY_MIN_PLAYERS) {
      this.phase = 'lobby';
      this.phaseTime = 0;
      return;
    }
    if (this.humans() >= 6) {
      this.startMatch();
      return;
    }
    if (this.phase === 'lobby') {
      this.phase = 'countdown';
      this.phaseTime = LOBBY_COUNTDOWN;
      return;
    }
    this.phaseTime -= SERVER_DT;
    if (this.phaseTime <= 0) this.startMatch();
  }

  private startMatch(): void {
    this.rebalanceTeams();
    this.clock.start();
    this.phase = this.clock.phase;
    this.phaseTime = this.clock.phaseTime;
    this.scoreEmerald = 0;
    this.scoreCrimson = 0;
    this.syncClockHud();
    for (const slot of this.slots) {
      if (!slot.human) continue;
      slot.human.kills = 0;
      slot.human.deaths = 0;
      slot.human.headshots = 0;
      slot.human.player.kills = 0;
      slot.human.player.deaths = 0;
      slot.human.player.headshots = 0;
      slot.human.player.damageDealt = 0;
      slot.human.player.pistolStart(0x00e676);
      this.spawnHuman(slot.human.player, slot);
    }
  }

  private beginRoundBuy(): void {
    for (const slot of this.slots) {
      if (!slot.human) continue;
      const p = slot.human.player;
      p.resetForRound(p.diedThisRound || !p.alive);
      this.spawnHuman(p, slot);
    }
  }

  private unlockLive(): void {
    for (const slot of this.slots) {
      if (slot.human) slot.human.player.spawnProtect = 0;
    }
  }

  private awardRound(): void {
    for (const slot of this.slots) {
      if (!slot.human) continue;
      const win = this.clock.roundWinner === slot.team;
      const bonus = win
        ? this.clock.lastWinBonus
        : slot.team === 'emerald'
          ? this.clock.lastLossBonusEmerald
          : this.clock.lastLossBonusCrimson;
      slot.human.player.cash += bonus;
    }
  }

  private finishMatch(): void {
    const winner = this.clock.matchWinner;
    for (const slot of this.slots) {
      if (!slot.human) continue;
      addStats(slot.human.wallet, { matches: 1, wins: winner && winner !== 'draw' && slot.team === winner ? 1 : 0 });
    }
  }

  private tally(): RoundTally {
    let emeraldAlive = 0;
    let crimsonAlive = 0;
    let emeraldDamage = 0;
    let crimsonDamage = 0;
    for (const slot of this.slots) {
      if (!slot.human) continue;
      if (slot.team === 'emerald') {
        if (slot.human.player.alive) emeraldAlive += 1;
        emeraldDamage += slot.human.player.damageDealt;
      } else {
        if (slot.human.player.alive) crimsonAlive += 1;
        crimsonDamage += slot.human.player.damageDealt;
      }
    }
    return { emeraldAlive, crimsonAlive, emeraldDamage, crimsonDamage };
  }

  private syncClockHud(): void {
    if (this.phase === 'lobby' || this.phase === 'countdown') return;
    this.phase = this.clock.phase;
    this.phaseTime = this.clock.phaseTime;
    this.scoreEmerald = this.clock.scoreEmerald;
    this.scoreCrimson = this.clock.scoreCrimson;
  }

  snapshot(online: number): SnapshotMsg {
    const events = this.events;
    this.events = [];
    const inMatch = this.phase !== 'lobby' && this.phase !== 'countdown';
    return {
      type: 'snapshot',
      t: Date.now(),
      phase: this.phase,
      phaseTime: Math.max(0, this.phaseTime),
      scoreEmerald: this.scoreEmerald,
      scoreCrimson: this.scoreCrimson,
      round: inMatch ? this.clock.round : 0,
      banner: inMatch ? this.clock.hudLine() : '',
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
      this.pushPose(human);
      return;
    }
    p.yaw = input.yaw;
    p.pitch = input.pitch;
    p.ads = input.ads && p.weapon !== 'knife' ? 1 : 0;
    if (this.clock.phase === 'buy' || this.clock.phase === 'round_end') {
      p.tickMove(SERVER_DT, 0, 0, false, false, false, this.brushes, _forward, _right, !!input.mobile, 1);
      p.tickWeapons(SERVER_DT, Date.now() / 1000);
      this.pushPose(human);
      human.input.reload = false;
      human.input.slot = 0;
      return;
    }
    if (this.clock.phase !== 'live' || this.clock.wipeBeat > 0) {
      human.input.reload = false;
      human.input.slot = 0;
      return;
    }
    if (input.slot === 1 && p.primary) p.switchTo(p.primary);
    if (input.slot === 2) p.switchTo(p.secondary);
    if (input.slot === 3) p.switchTo('knife');
    if (input.reload) p.reloadQueued = true;
    if (p.reloadQueued) p.tryReload();
    p.tickMove(SERVER_DT, input.mx, input.mz, input.walk, input.crouch, input.jump, this.brushes, _forward, _right, !!input.mobile, 1);
    p.tickWeapons(SERVER_DT, Date.now() / 1000);
    this.pushPose(human);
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
    const rewindMs = Math.min(150, attacker.human?.rttMs ?? 40);
    for (const slot of this.slots) {
      if (slot.team === team) continue;
      const target = this.rewoundActor(slot, rewindMs);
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
      this.events.push({
        kind: 'kill',
        killer: this.nameOf(attacker),
        victim: this.nameOf(victim),
        weapon: weaponName,
        headshot: group === 'head',
      });
      const tally = this.tally();
      if (tally.emeraldAlive <= 0 || tally.crimsonAlive <= 0) this.clock.noteWipe();
    }
  }

  private hurt(slot: Slot, dmg: number, fromX: number, fromZ: number): boolean {
    if (slot.human) {
      if (slot.human.player.isDead) return false;
      const killed = slot.human.player.applyDamage(dmg, fromX, fromZ);
      if (killed) {
        slot.human.deaths += 1;
        addStats(slot.human.wallet, { deaths: 1 });
      }
      return killed;
    }
    return false;
  }

  private addKillCredit(slot: Slot, dmg: number, headshot: boolean, killed: boolean): void {
    if (!slot.human) return;
    slot.human.player.damageDealt += dmg;
    if (!killed) return;
    slot.human.kills += 1;
    slot.human.player.kills += 1;
    slot.human.player.cash += killReward(headshot);
    if (headshot) {
      slot.human.headshots += 1;
      slot.human.player.headshots += 1;
    }
    addStats(slot.human.wallet, { liquidations: 1, headshots: headshot ? 1 : 0 });
  }

  private spawnHuman(player: Player, slot: Slot): void {
    const spots = teamSpawns(slot.team);
    const s = spots[slot.id % 3]!;
    player.spawn(s.x, s.y, s.z, this.brushes);
    player.yaw = slot.team === 'emerald' ? Math.PI : 0;
    if (slot.human) {
      slot.human.poses.length = 0;
      this.pushPose(slot.human);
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

  private pushPose(human: HumanSlot): void {
    const p = human.player;
    human.poses.push({
      t: Date.now(),
      x: p.pos.x,
      y: p.pos.y,
      z: p.pos.z,
      height: p.height,
      eye: p.eye,
      alive: p.alive,
    });
    if (human.poses.length > 16) human.poses.shift();
  }

  private rewoundActor(slot: Slot, rewindMs: number): { x: number; y: number; z: number; height: number; eye: number; alive: boolean } | null {
    if (!slot.human) return null;
    const poses = slot.human.poses;
    if (poses.length === 0) return this.actorOf(slot);
    const targetT = Date.now() - rewindMs;
    let prev = poses[0]!;
    let next = poses[poses.length - 1]!;
    for (let i = 0; i < poses.length; i++) {
      const pose = poses[i]!;
      if (pose.t <= targetT) prev = pose;
      if (pose.t >= targetT) {
        next = pose;
        break;
      }
    }
    if (prev === next || next.t === prev.t) {
      return { x: next.x, y: next.y, z: next.z, height: next.height, eye: next.eye, alive: next.alive };
    }
    const t = Math.max(0, Math.min(1, (targetT - prev.t) / (next.t - prev.t)));
    return {
      x: prev.x + (next.x - prev.x) * t,
      y: prev.y + (next.y - prev.y) * t,
      z: prev.z + (next.z - prev.z) * t,
      height: prev.height + (next.height - prev.height) * t,
      eye: prev.eye + (next.eye - prev.eye) * t,
      alive: next.alive,
    };
  }

  private actorOf(slot: Slot): { x: number; y: number; z: number; height: number; eye: number; alive: boolean } | null {
    if (slot.human) {
      const p = slot.human.player;
      return { x: p.pos.x, y: p.pos.y, z: p.pos.z, height: p.height, eye: p.eye, alive: p.alive };
    }
    return null;
  }

  private nameOf(slot: Slot): string {
    return slot.human?.name ?? slot.bot?.name ?? `SLOT-${slot.id}`;
  }

  private weaponOf(slot: Slot): WeaponId {
    return slot.human?.player.weapon ?? slot.bot?.weapon ?? 'pistol';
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
        cash: p.cash,
        primary: p.primary,
        secondary: p.secondary,
        cosmetics: slot.human.cosmetics,
      };
    }
    throw new Error('PVP snapshot requires a human slot');
  }
}

function emptyInput(): InputMsg {
  return { type: 'input', seq: 0, mx: 0, mz: 0, yaw: 0, pitch: 0, fire: false, ads: false, jump: false, crouch: false, reload: false, walk: false, slot: 0, mobile: false };
}
