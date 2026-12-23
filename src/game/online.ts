import { NetClient, type ArenaListener, type Connection } from '../net/client.ts';
import { Prediction } from '../net/prediction.ts';
import type { ChatLine, CombatEvent, LobbyPlayer, MatchReward, RoomInfo, SnapshotMsg } from '../net/protocol.ts';
import type { GameAudio } from './audio/audio.ts';
import { makeRayHit, raycastWorld } from './engine/collision.ts';
import type { Effects } from './engine/effects.ts';
import type { Input } from './engine/input.ts';
import type { KillEffects } from './engine/killEffects.ts';
import { angDelta, lookDir } from './engine/math.ts';
import type { Pickups } from './engine/pickups.ts';
import type { Portrait } from './engine/portrait.ts';
import { RemoteAgents } from './engine/remoteAgents.ts';
import type { Renderer } from './engine/renderer.ts';
import { makeActorHit, raycastActor } from './entities/hitboxes.ts';
import type { Player } from './entities/player.ts';
import { loadMap, type ArenaId, type ArenaMap } from './maps/map.ts';
import { MODES } from './modes.ts';
import type { WeaponId, World } from './types.ts';
import type { Chat, Side } from './ui/chat.ts';
import type { Hud } from './ui/hud.ts';
import { LOADOUT_GUNS, type LoadoutPicker } from './ui/loadout.ts';
import type { FireControl } from './weapons/fireControl.ts';
import type { Viewmodel } from './weapons/viewmodel.ts';

interface Context {
  player: Player;
  input: Input;
  view: Viewmodel;
  renderer: Renderer;
  audio: GameAudio;
  effects: Effects;
  killEffects: KillEffects;
  pickups: Pickups;
  portrait: Portrait;
  fire: FireControl;
  hud: Hud;
  chat: Chat;
  picker: LoadoutPicker;
  /** Load a map's artwork if it isn't up already. */
  select(id: ArenaId): ArenaMap;
  loadout(): { primary: WeaponId; secondary: WeaponId };
  choose(id: WeaponId): void;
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
  private readonly ray = makeRayHit();
  private readonly target = makeActorHit();
  private readonly dir = { x: 0, y: 0, z: 0 };
  private readonly panel = document.getElementById('room-status')!;
  private readonly message = document.getElementById('room-message')!;
  private world: World = loadMap('mirage');
  private arena?: ArenaId;
  private round = -1;
  private self = -1;
  private players: LobbyPlayer[] = [];
  private teams = true;
  private equipped = '';
  private lastCue = -1;
  private phase = '';
  private sliding = false;
  /** Who to look at while waiting to respawn. */
  private nemesis = -1;
  private turn = 0;
  private pay: MatchReward | null = null;
  room: RoomInfo | null = null;
  active = false;
  ready = false;

  constructor(ctx: Context) {
    this.ctx = ctx;
    this.agents = new RemoteAgents(ctx.renderer.scene);
    this.prediction = new Prediction(ctx.player);
    this.agents.heard = (what, f, left) => {
      if (what === 'slide') ctx.audio.slide(f.x, f.y, f.z, false);
      else ctx.audio.footstep(f.x, f.y, f.z, false, left, this.world.brushes);
    };
  }

  get offset() { return this.prediction.offset; }
  get frame() { return this.client.frames.latest; }

  start(connection: Connection): void {
    this.active = true;
    this.pay = null;
    this.ctx.hud.setOnline(true, this.ctx.input.mobile);
    this.ctx.chat.clear();
    this.client.connect(connection);
  }

  status(message: string): void {
    this.ready = false;
    this.message.textContent = message;
    this.panel.classList.remove('hidden');
    this.ctx.input.reset();
    this.ctx.changed();
  }

  joined(slot: number, resumed: boolean, room: RoomInfo): void {
    this.self = slot;
    this.room = room;
    this.teams = MODES[room.mode].teams;
    this.prediction.reset();
    if (!resumed) this.round = -1;
    this.ctx.hud.match.joined(room, slot);
    const { primary, secondary } = this.ctx.loadout();
    this.ctx.picker.show(primary, secondary);
  }

  roster(players: LobbyPlayer[]): void {
    this.players = players;
    this.agents.setRoster(players, this.self, this.teams);
    this.ctx.hud.match.setRoster(players);
  }

  chat(line: ChatLine): void {
    const from = this.players.find(p => p.name === line.from);
    const side: Side = from?.id === this.self ? 'you' : !from ? '' : this.agents.isAlly(from.id) ? 'mine' : 'theirs';
    this.ctx.chat.add(line, side);
  }

  notice(message: string): void { this.ctx.chat.notice(message); }

  say(team: boolean, text: string): void { this.client.chat(team && this.teams ? 'team' : 'match', text); }

  /** Held until the results are on screen. The two arrive in either order. */
  reward(reward: MatchReward): void { this.pay = reward; }

  failed(message: string): void { this.ctx.failed(message); }

  /** Takes effect at the next spawn. */
  changeLoadout(): void {
    const { primary, secondary } = this.ctx.loadout();
    this.client.loadout(primary, secondary);
    this.ctx.picker.show(primary, secondary);
  }

  snapshot(frame: SnapshotMsg): void {
    const { hud, effects, killEffects, input, audio, pickups, select } = this.ctx;
    const me = frame.fighters[this.self];
    if (!me?.active || !me.connected || !frame.self) return;
    if (this.arena !== frame.arena || this.round !== frame.round) {
      if (this.arena !== frame.arena) {
        const map = select(frame.arena);
        this.world = map;
        pickups.build(map, true);
      }
      this.arena = frame.arena;
      this.round = frame.round;
      this.prediction.reset();
      effects.reset();
      killEffects.reset();
      hud.reset();
      this.forget();
    }
    const canMove = frame.phase === 'live' || frame.phase === 'warmup', combat = frame.combat;
    if (this.phase !== frame.phase) {
      this.phase = frame.phase;
      if (frame.phase === 'live') audio.startMusic('combat');
      else audio.stopMusic();
      if (frame.phase === 'results') audio.outcome(this.won(frame));
    }
    const fresh = this.prediction.reconcile(frame.self, frame.t, canMove, this.world, combat);
    if (fresh) {
      input.respawn();
      this.equipped = '';
      this.sliding = false;
      this.forget();
    }
    this.equip();
    const cue = frame.phase === 'countdown' ? Math.ceil(frame.phaseTime) : 0;
    if (cue !== this.lastCue && (cue || frame.phase === 'live' && this.lastCue > 0)) audio.countdown(!cue);
    this.lastCue = cue;
    if (this.ready) return;
    this.ready = true;
    this.panel.classList.add('hidden');
    this.ctx.changed();
  }

  private won(frame: SnapshotMsg): boolean {
    const me = frame.fighters[this.self]!;
    if (this.teams) return (me.team === 'emerald') === frame.scoreEmerald > frame.scoreCrimson && frame.scoreEmerald !== frame.scoreCrimson;
    return frame.fighters.every(f => !f.active || f.id === me.id || f.score < me.score || f.score === me.score && f.deaths > me.deaths);
  }

  private forget(): void {
    this.nemesis = -1;
    this.turn = 0;
    this.ctx.portrait.hide();
  }

  private equip(): void {
    const { fire, player } = this.ctx;
    if (this.equipped === player.weapon) return;
    this.equipped = player.weapon;
    fire.equip();
  }

  private who(id: number): LobbyPlayer | undefined { return this.players.find(p => p.id === id); }

  event(e: CombatEvent): void {
    const { audio, effects, hud, player, view } = this.ctx;
    const mine = e.attacker === this.self, snap = this.frame;
    if (e.killed) this.killed(e, mine, snap);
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
    }
  }

  private killed(e: CombatEvent, mine: boolean, snap: SnapshotMsg | null): void {
    const { audio, hud, killEffects, player, portrait } = this.ctx;
    const killer = this.who(e.attacker), victim = this.who(e.victim), died = e.victim === this.self;
    hud.match.kill({
      killer, victim, weapon: e.weapon, headshot: e.headshot, medals: e.medals, multi: e.multi, streak: e.streak, mine, died,
      friendlyKiller: this.agents.isAlly(e.attacker), friendlyVictim: this.agents.isAlly(e.victim),
    });
    const at = snap?.fighters[e.victim];
    if (at && killer && !died) {
      // Whoever scored it picks what is left behind. Not in your own face, though.
      const effect = killer.outfit.effect;
      killEffects.burst(effect, at.x, at.y, at.z);
      if (effect === 'coins') audio.coins(at.x, at.y, at.z);
    }
    if (mine) {
      audio.killConfirm('scout', e.headshot);
      if (e.multi > 1) audio.multiKill(e.multi);
    }
    if (!died) return;
    const them = snap?.fighters[e.attacker];
    this.nemesis = e.attacker === this.self ? -1 : e.attacker;
    this.turn = 0;
    if (killer && this.nemesis >= 0) portrait.show(killer.outfit, e.weapon);
    hud.match.died(killer, e.weapon, e.headshot, them?.health ?? 0, them ? Math.hypot(them.x - player.pos.x, them.z - player.pos.z) / 40 : 0);
  }

  /** Mobile auto-fire is a trigger only. The arena repeats all shot tests. */
  private onTarget(): boolean {
    const p = this.ctx.player, d = this.dir;
    const x = p.pos.x, y = p.pos.y + p.eye, z = p.pos.z;
    lookDir(p.yaw + p.punchY, p.pitch + p.punchP, d);
    const range = p.def.range;
    const limit = raycastWorld(x, y, z, d.x, d.y, d.z, range, this.world.brushes, this.ray) ? this.ray.dist : range;
    for (const f of this.client.frames.sample(performance.now())) {
      if (f.id === this.self || !f.active || !f.connected || !f.alive || f.spawnProtect > 0 || this.agents.isAlly(f.id)) continue;
      if (raycastActor(x, y, z, d.x, d.y, d.z, limit, f.id, f.x, f.y, f.z, f.height, this.target)) return true;
    }
    return false;
  }

  tick(enabled: boolean, autoFire: boolean): void {
    const snap = this.frame;
    if (!this.ready || !snap) return;
    const { input, player: p, audio, view, hud, chat } = this.ctx;
    if (input.debugToggle) hud.showDebug = !hud.showDebug;
    if (enabled && input.chatKey) chat.open(input.chatKey === 'team' && this.teams ? 'team' : 'match');
    if (enabled && input.inviteKey && snap.phase === 'warmup') void hud.match.share();
    if (!p.alive || snap.phase === 'results') {
      // The number row picks the next guns while there is nothing else to do.
      const gun = LOADOUT_GUNS[input.weaponSlot - 1];
      if (enabled && gun && !p.alive && snap.mode !== 'gungame') this.ctx.choose(gun);
      input.endFrame();
      return;
    }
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
    cmd.fire = enabled && snap.combat && (input.firePressed || ((p.def.automatic || p.weapon === 'knife') && input.fireDown) ||
      (input.mobile && autoFire && !p.state.reload && p.state.cooldown <= 0 && this.onTarget()));
    const weapon = p.weapon, reload = p.state.reload, seated = p.state.refilled;
    const fired = this.prediction.predict(cmd, this.world);
    this.client.input(cmd);
    input.endFrame();
    if (p.launched) audio.pad(p.pos.x, p.pos.y, p.pos.z, true);
    const sliding = p.slide > 0;
    if (sliding && !this.sliding) audio.slide(p.pos.x, p.pos.y, p.pos.z, true);
    this.sliding = sliding;
    if (!enabled) return;
    audio.setListener(p.pos.x, p.pos.y + p.eye, p.pos.z, p.yaw);
    if (!cmd.walk && p.onGround && !sliding && p.stepDistance > 78 && p.speed > 40) {
      p.stepDistance = 0;
      audio.footstep(p.pos.x, p.pos.y, p.pos.z, true, p.footLeft, this.world.brushes);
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
    const m = fire.muzzle, d = this.dir, wall = this.ray;
    view.getMuzzleNdc(m);
    m.z = 0.35;
    m.unproject(renderer.camera);
    lookDir(p.yaw + p.punchY, p.pitch + p.punchP, d);
    if (!p.def.suppressed) effects.spawnBarrelSmoke(m.x, m.y, m.z, d.x, d.y, d.z);
    if (p.weapon !== 'rail') effects.spawnBrass(m.x, m.y, m.z, Math.cos(p.yaw), -Math.sin(p.yaw));
    const hit = raycastWorld(x, y, z, d.x, d.y, d.z, p.def.range, this.world.brushes, wall);
    const dist = hit ? wall.dist : p.def.range;
    effects.spawnTracer(m.x, m.y, m.z, x + d.x * dist, y + d.y * dist, z + d.z * dist, 0xffe08a);
    if (hit) effects.spawnDecal(wall.px, wall.py, wall.pz, wall.nx, wall.ny, wall.nz);
  }

  /** The camera is already placed. While down, turn it to face whoever did it. */
  draw(dt: number): void {
    const frame = this.frame;
    if (!frame) return;
    const { renderer, pickups, hud, player, audio } = this.ctx, cam = renderer.camera;
    const now = performance.now(), frames = this.client.frames, poses = frames.sample(now);
    if (!player.alive && this.nemesis >= 0) {
      const f = poses[this.nemesis];
      this.turn = Math.min(1, this.turn + dt * 2.2);
      const k = this.turn * this.turn * (3 - 2 * this.turn);
      cam.position.y += 22 * k;
      if (f?.active) {
        const dx = f.x - cam.position.x, dy = f.y + 46 - cam.position.y, dz = f.z - cam.position.z;
        cam.rotation.y += angDelta(cam.rotation.y, Math.atan2(-dx, -dz)) * k;
        cam.rotation.x += (Math.atan2(dy, Math.hypot(dx, dz)) - cam.rotation.x) * k;
      }
    }
    cam.updateMatrixWorld();
    this.agents.sync(poses, dt, cam, this.world);
    pickups.update(dt, frame.powers, (kind, x, y, z) => {
      const near = player.alive && Math.hypot(player.pos.x - x, player.pos.z - z) < 60 && Math.abs(player.pos.y - y) < 60;
      audio.pickup(x, y, z, near, kind === 'double' || kind === 'rail' || kind === 'speed');
    });
    this.prediction.smooth(dt);
    hud.match.sync(frame, player, frames.ping, dt);
    if (this.pay && frame.phase === 'results') {
      hud.match.setReward(this.pay);
      if (this.pay.after.level > this.pay.before.level) audio.levelUp();
      this.pay = null;
    }
  }

  get network(): string {
    const f = this.client.frames;
    return `RTT ${Math.round(f.ping)} ms  JITTER ${Math.round(f.jitter)}  LATE ${Math.round(f.late * 100)}%\n`
      + `AGE ${Math.round(f.age(performance.now()))}  CORRECTIONS ${this.prediction.corrections}  SNAPS ${this.prediction.snaps}`;
  }

  diagnostics() {
    const frames = this.client.frames, f = this.frame;
    return {
      ready: this.ready, slot: this.self, team: f?.fighters[this.self]?.team, room: this.room?.code, mode: f?.mode,
      phase: f?.phase, time: f?.phaseTime, round: f?.round, humans: f?.humans,
      emerald: f?.scoreEmerald, crimson: f?.scoreCrimson, life: f?.fighters[this.self]?.life,
      rtt: frames.ping, jitter: frames.jitter, age: frames.age(performance.now()), late: frames.late,
      corrections: this.prediction.corrections, snaps: this.prediction.snaps, pending: this.prediction.pending,
      others: f?.fighters.filter(o => o.active && o.id !== this.self).map(o => ({
        id: o.id, x: o.x, y: o.y, z: o.z, alive: o.alive, health: o.health, weapon: o.weapon, ally: this.agents.isAlly(o.id), name: this.who(o.id)?.name, bot: this.who(o.id)?.bot,
      })),
    };
  }

  leave(): void {
    this.client.leave();
    this.agents.clear();
    this.ctx.pickups.clear();
    this.ctx.killEffects.reset();
    this.forget();
    this.arena = undefined;
    this.round = this.self = this.lastCue = -1;
    this.phase = '';
    this.players = [];
    this.room = this.pay = null;
    this.active = this.ready = false;
    this.panel.classList.add('hidden');
    this.ctx.chat.clear();
    this.ctx.hud.setOnline(false, this.ctx.input.mobile);
  }
}
