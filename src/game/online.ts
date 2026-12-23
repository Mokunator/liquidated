import { NetClient, type ArenaListener, type Connection } from '../net/client.ts';
import { Prediction } from '../net/prediction.ts';
import type { CombatEvent, LobbyPlayer, SnapshotMsg } from '../net/protocol.ts';
import type { GameAudio } from './audio/audio.ts';
import { makeRayHit, raycastWorld } from './engine/collision.ts';
import type { Effects } from './engine/effects.ts';
import type { Input } from './engine/input.ts';
import { lookDir } from './engine/math.ts';
import { RemoteAgents } from './engine/remoteAgents.ts';
import type { Renderer } from './engine/renderer.ts';
import { makeActorHit, raycastActor } from './entities/hitboxes.ts';
import type { Player } from './entities/player.ts';
import type { ArenaId } from './maps/map.ts';
import type { Brush } from './types.ts';
import type { Hud } from './ui/hud.ts';
import type { FireControl } from './weapons/fireControl.ts';
import type { Viewmodel } from './weapons/viewmodel.ts';
import { WEAPONS } from './weapons/weapons.ts';

interface Context {
  player: Player;
  input: Input;
  view: Viewmodel;
  renderer: Renderer;
  audio: GameAudio;
  effects: Effects;
  fire: FireControl;
  hud: Hud;
  select(id: ArenaId): readonly Brush[];
  changed(): void;
  failed(message: string): void;
}

/** Online play reuses the Gauntlet camera, input, character and presentation,
 * but never ticks its bots, applies local damage or banks a solo run. */
export class OnlineGame implements ArenaListener {
  private readonly ctx: Context;
  private readonly client = new NetClient(this);
  private readonly agents: RemoteAgents;
  private readonly prediction: Prediction;
  private readonly world = makeRayHit();
  private readonly target = makeActorHit();
  private readonly dir = { x: 0, y: 0, z: 0 };
  private readonly panel = document.getElementById('room-status')!;
  private readonly message = document.getElementById('room-message')!;
  private brushes: readonly Brush[] = [];
  private arena?: ArenaId;
  private round = -1;
  private self = -1;
  private players: LobbyPlayer[] = [];
  private network = '';
  private nextUpdate = 0;
  private equipped = '';
  private lastCue = -1;
  private musicPhase = '';
  active = false;
  ready = false;
  waiting = false;

  constructor(ctx: Context) {
    this.ctx = ctx;
    this.agents = new RemoteAgents(ctx.renderer.scene);
    this.prediction = new Prediction(ctx.player);
  }

  get offset() { return this.prediction.offset; }
  get frame() { return this.client.frames.latest; }

  start(connection: Connection): void {
    this.active = true;
    this.ctx.hud.setOnline(true, this.ctx.input.mobile);
    this.client.connect(connection);
  }

  status(message: string, waiting: boolean): void {
    this.ready = false;
    this.waiting = waiting;
    this.message.textContent = message;
    this.panel.classList.remove('hidden');
    this.ctx.input.reset();
    this.ctx.changed();
  }

  joined(slot: number, resumed: boolean): void {
    this.self = slot;
    this.prediction.reset();
    if (!resumed) this.round = -1;
  }

  roster(players: LobbyPlayer[]): void {
    this.players = players;
    this.agents.setRoster(players, this.self);
  }

  failed(message: string): void { this.ctx.failed(message); }

  snapshot(frame: SnapshotMsg): void {
    const { hud, effects, input, audio, player, select } = this.ctx;
    const me = frame.fighters[this.self];
    if (!me?.active || !me.connected) return;
    if (this.arena !== frame.arena || this.round !== frame.round) {
      this.arena = frame.arena;
      this.round = frame.round;
      this.brushes = select(frame.arena);
      this.prediction.reset();
      effects.reset();
      hud.reset();
    }
    const canMove = frame.phase === 'live' || frame.phase === 'warmup';
    const combat = frame.phase === 'live';
    if (this.musicPhase !== frame.phase) {
      this.musicPhase = frame.phase;
      if (combat) audio.startMusic('combat');
      else audio.stopMusic();
    }
    const fresh = this.prediction.reconcile(me, frame.t, canMove, this.brushes, combat);
    if (fresh) {
      input.reset();
      this.equipped = '';
    }
    this.equip();
    const cue = frame.phase === 'countdown' ? Math.ceil(frame.phaseTime) : 0;
    if (cue !== this.lastCue && (cue || frame.phase === 'live' && this.lastCue > 0)) audio.countdown(!cue);
    this.lastCue = cue;
    if (!player.alive) input.endFrame();
    if (this.ready) return;
    this.ready = true;
    this.waiting = false;
    this.panel.classList.add('hidden');
    this.ctx.changed();
  }

  private equip(): void {
    const { fire, player } = this.ctx;
    if (this.equipped === player.weapon) return;
    this.equipped = player.weapon;
    fire.equip();
  }

  private name(id: number): string {
    for (const player of this.players) if (player.id === id) return player.name;
    return 'Agent';
  }

  event(e: CombatEvent): void {
    const { audio, effects, hud, player, view } = this.ctx;
    const mine = e.attacker === this.self;
    if (e.killed) hud.onlineKill(this.name(e.attacker), this.name(e.victim), WEAPONS[e.weapon].name, e.headshot, mine);
    const snap = this.frame;
    if (!snap || snap.round !== e.round || snap.fighters[e.attacker]?.life !== e.life) return;
    if (!e.continuation && !mine) {
      this.agents.fire(e.attacker);
      audio.gunshot(e.ox, e.oy, e.oz, e.weapon, false);
      if (e.weapon !== 'knife') effects.spawnTracer(e.ox, e.oy, e.oz, e.tx, e.ty, e.tz, 0xffd18d);
    }
    if (e.victim < 0 || snap.fighters[e.victim]?.life !== e.victimLife) return;
    if (e.victim === this.self) {
      player.hurtFlash = 1;
      player.lastHurt = 0.55;
      player.hurtDir = Math.atan2(e.ox - player.pos.x, player.pos.z - e.oz) + player.yaw;
      audio.hurt(e.headshot);
      view.flinchHit();
    } else {
      this.agents.flash(e.victim, e.headshot);
      effects.spawnBlood(e.tx, e.ty, e.tz, 0, 0.2, 0);
    }
    if (mine) {
      hud.flashHit(e.killed, e.headshot);
      if (e.headshot) audio.headshot();
      else audio.bodyHit();
      effects.spawnPopup(e.tx, e.ty + 8, e.tz, e.damage, e.headshot);
      if (e.killed) audio.killConfirm('scout', e.headshot);
    }
  }

  /** Mobile auto-fire is a trigger only. The arena repeats all shot tests. */
  private onTarget(snap: SnapshotMsg): boolean {
    const p = this.ctx.player, d = this.dir;
    const x = p.pos.x, y = p.pos.y + p.eye, z = p.pos.z;
    lookDir(p.yaw + p.punchY, p.pitch + p.punchP, d);
    const range = p.def.range;
    const limit = raycastWorld(x, y, z, d.x, d.y, d.z, range, this.brushes, this.world) ? this.world.dist : range;
    for (const f of this.client.frames.sample(performance.now())) {
      if (!f.active || !f.connected || !f.alive || f.spawnProtect > 0 || f.team === snap.fighters[this.self]!.team) continue;
      if (raycastActor(x, y, z, d.x, d.y, d.z, limit, f.id, f.x, f.y, f.z, f.height, this.target)) return true;
    }
    return false;
  }

  tick(enabled: boolean, autoFire: boolean): void {
    const snap = this.frame;
    if (!this.ready || !snap) return;
    const { input, player: p, audio, view, hud } = this.ctx;
    if (input.debugToggle) hud.showDebug = !hud.showDebug;
    if (!p.alive || snap.phase === 'results') { input.endFrame(); return; }
    const cmd = this.prediction.begin();
    const axis = input.axis();
    cmd.mx = enabled ? axis.x : 0;
    cmd.mz = enabled ? axis.z : 0;
    cmd.yaw = p.yaw; cmd.pitch = p.pitch;
    cmd.interpolation = this.client.frames.delay;
    cmd.jump = enabled && (input.jumpPressed || input.jumpHeld);
    cmd.crouch = enabled && input.crouching;
    cmd.walk = enabled && !input.mobile && input.walking;
    cmd.reload = enabled && input.reloadPressed;
    cmd.ads = enabled && input.adsDown;
    const slot = input.weaponSlot;
    cmd.slot = enabled && (slot === 1 || slot === 2 || slot === 3) ? slot : 0;
    if (enabled && input.cycleWeapon) cmd.slot = ((p.def.slot + 2 + input.cycleDir) % 3 + 1) as 1 | 2 | 3;
    const live = snap.phase === 'live';
    cmd.fire = enabled && live && (input.firePressed || ((p.def.automatic || p.weapon === 'knife') && input.fireDown) ||
      (input.mobile && autoFire && !p.state.reload && p.state.cooldown <= 0 && this.onTarget(snap)));
    const weapon = p.weapon, reload = p.state.reload, seated = p.state.refilled;
    const fired = this.prediction.predict(cmd, this.brushes);
    this.client.input(cmd);
    input.endFrame();
    if (!enabled) return;
    audio.setListener(p.pos.x, p.pos.y + p.eye, p.pos.z, p.yaw);
    if (!cmd.walk && p.onGround && p.stepDistance > 78 && p.speed > 40) {
      p.stepDistance = 0;
      audio.footstep(p.pos.x, p.pos.y, p.pos.z, true, p.footLeft, this.brushes);
      p.footLeft = !p.footLeft;
    }
    if (weapon !== p.weapon) { this.equip(); audio.drawClick(); }
    else if (!reload && p.state.reload) audio.reloadClick('release', weapon);
    else if (!seated && p.state.refilled) audio.reloadClick('seat', weapon);
    else if (reload && !p.state.reload) audio.reloadClick('rack', weapon);
    view.setReload(p.state.reload / (p.def.reloadTime || 1));
    if (fired) this.feedback();
  }

  private feedback(): void {
    const { player: p, view, audio, effects, fire, renderer } = this.ctx;
    const x = p.pos.x, y = p.pos.y + p.eye, z = p.pos.z;
    audio.gunshot(x, y, z, p.weapon, true);
    view.kickFire();
    if (p.weapon === 'knife') return;
    const m = fire.muzzle, d = this.dir, wall = this.world;
    view.getMuzzleNdc(m);
    m.z = 0.35;
    m.unproject(renderer.camera);
    lookDir(p.yaw + p.punchY, p.pitch + p.punchP, d);
    if (!p.def.suppressed) effects.spawnBarrelSmoke(m.x, m.y, m.z, d.x, d.y, d.z);
    if (p.weapon !== 'rail') effects.spawnBrass(m.x, m.y, m.z, Math.cos(p.yaw), -Math.sin(p.yaw));
    const hit = raycastWorld(x, y, z, d.x, d.y, d.z, p.def.range, this.brushes, wall);
    const dist = hit ? wall.dist : p.def.range;
    effects.spawnTracer(m.x, m.y, m.z, x + d.x * dist, y + d.y * dist, z + d.z * dist, 0xffe08a);
    if (hit) effects.spawnDecal(wall.px, wall.py, wall.pz, wall.nx, wall.ny, wall.nz);
  }

  draw(dt: number): void {
    const frame = this.frame;
    if (!frame) return;
    const now = performance.now(), frames = this.client.frames;
    this.agents.sync(frames.sample(now), dt);
    this.prediction.smooth(dt);
    if (now >= this.nextUpdate) {
      this.nextUpdate = now + 250;
      this.network = `${Math.round(frames.ping)} ms · Jitter ${Math.round(frames.jitter)} · Late ${Math.round(frames.late * 100)}%`
        + ` · Age ${Math.round(frames.age(now))} · Corr ${this.prediction.corrections}`;
    }
    this.ctx.hud.online(frame, this.players, this.self, this.network);
  }

  diagnostics() {
    const frames = this.client.frames, f = this.frame;
    return {
      ready: this.ready, slot: this.self, team: f?.fighters[this.self]?.team,
      phase: f?.phase, time: f?.phaseTime, round: f?.round, humans: f?.humans,
      emerald: f?.scoreEmerald, crimson: f?.scoreCrimson, life: f?.fighters[this.self]?.life,
      rtt: frames.ping, jitter: frames.jitter, age: frames.age(performance.now()), late: frames.late,
      corrections: this.prediction.corrections, snaps: this.prediction.snaps, pending: this.prediction.pending,
    };
  }

  leave(): void {
    this.client.leave();
    this.agents.clear();
    this.arena = undefined;
    this.round = this.self = this.lastCue = -1;
    this.musicPhase = '';
    this.players = [];
    this.active = this.ready = this.waiting = false;
    this.panel.classList.add('hidden');
    this.ctx.hud.setOnline(false, this.ctx.input.mobile);
  }
}
