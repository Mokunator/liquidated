import { Vector3 } from 'three';
import type { GameAudio } from '../audio/audio.ts';
import { DEG2RAD, MOUSE_YAW } from '../constants.ts';
import { losClear, makeRayHit, raycastWorld } from '../engine/collision.ts';
import type { Effects } from '../engine/effects.ts';
import type { Input } from '../engine/input.ts';
import { angDelta, clamp, damp, lookDir, rand } from '../engine/math.ts';
import type { Renderer } from '../engine/renderer.ts';
import type { Bot } from '../entities/bots.ts';
import { makeActorHit, raycastActor } from '../entities/hitboxes.ts';
import type { Player } from '../entities/player.ts';
import type { ActorHit, Brush, WeaponId } from '../types.ts';
import type { Hud } from '../ui/hud.ts';
import { enemyShotDamage, playerShotDamage } from './ballistics.ts';
import type { Viewmodel } from './viewmodel.ts';
import { RELOAD, weaponSpread } from './weapons.ts';

interface CombatContext {
  player: Player;
  bots: readonly Bot[];
  brushes: readonly Brush[];
  input: Input;
  renderer: Renderer;
  view: Viewmodel;
  effects: Effects;
  audio: GameAudio;
  hud: Hud;
  kill: (bot: Bot, headshot: boolean) => void;
}

/** Analytic brush and hit-zone rays avoid Three's per-intersection objects.
 * A single sorted scratch list handles sidearms, piercing rounds and autofire. */
export class FireControl {
  private readonly ctx: CombatContext;
  private readonly world = makeRayHit();
  private readonly target = makeActorHit();
  private readonly hits: ActorHit[];
  private readonly direction = new Vector3();
  readonly muzzle = new Vector3();
  private reloadStage = 0;
  lookX = 0;
  lookY = 0;

  constructor(ctx: CombatContext) {
    this.ctx = ctx;
    this.hits = ctx.bots.map(makeActorHit);
  }

  setBrushes(brushes: readonly Brush[]): void { this.ctx.brushes = brushes; }

  equip(): void {
    this.reloadStage = 0;
    this.ctx.view.setWeapon(this.ctx.player.weapon);
    this.ctx.view.setReload(0);
  }

  look(dt: number, assistBots = true): void {
    const { input, player, bots, brushes } = this.ctx;
    this.lookX = input.mouseDX + input.lookDX;
    this.lookY = input.mouseDY + input.lookDY;
    if (!this.lookX && !this.lookY && (!assistBots || !input.mobile || !input.aimAssist || player.speed < 20)) return;
    input.consumeMouse();
    const scale = (input.mobile ? input.lookSensitivity * 0.42 : input.sensitivity * MOUSE_YAW) * DEG2RAD;
    player.yaw -= this.lookX * scale;
    player.pitch -= this.lookY * scale;
    player.pitch = clamp(player.pitch, -89 * DEG2RAD, 89 * DEG2RAD);
    if (!assistBots || !input.mobile || !input.aimAssist) return;
    const { x, z } = player.pos;
    const y = player.pos.y + player.eye;
    lookDir(player.yaw, player.pitch, this.direction);
    let best = Math.cos(6 * DEG2RAD), yaw = player.yaw, pitch = player.pitch;
    for (const bot of bots) {
      if (!bot.active || !bot.alive) continue;
      const dx = bot.pos.x - x, dy = bot.pos.y + bot.height * 0.72 - y, dz = bot.pos.z - z;
      const dot = (dx * this.direction.x + dy * this.direction.y + dz * this.direction.z) / (Math.hypot(dx, dy, dz) || 1);
      if (dot <= best || !losClear(x, y, z, x + dx, y + dy, z + dz, brushes)) continue;
      best = dot;
      yaw = Math.atan2(-dx, -dz);
      pitch = Math.atan2(dy, Math.hypot(dx, dz));
    }
    player.yaw += angDelta(player.yaw, yaw) * Math.min(1, dt * 2.1);
    player.pitch = damp(player.pitch, pitch, 1.8, dt);
  }

  tick(dt: number, time: number, live: boolean, auto: boolean): void {
    const { input, player, audio, view } = this.ctx;
    const slot = input.weaponSlot;
    const id: WeaponId | null = slot === 1 || slot === 2 || slot === 3 ? player.slotWeapon(slot) : null;
    if ((id && player.switchTo(id)) || (input.cycleWeapon && player.cycleOwned(input.cycleDir))) {
      this.equip();
      audio.drawClick();
    }
    const def = player.def, state = player.state;
    const melee = def.id === 'knife';
    player.ads = damp(player.ads, input.adsDown && !melee && !state.reload ? 1 : 0, 19, dt);
    player.tickWeapons(dt, time);
    if (!live) return;
    if (input.reloadPressed || (!melee && !state.mag && state.cooldown <= 0)) {
      if (player.tryReload()) this.reloadStage = 1;
    }
    const remaining = state.reload / (def.reloadTime || 1);
    view.setReload(remaining);
    if (state.reload > 0) {
      if (this.reloadStage === 1 && 1 - remaining >= RELOAD.release) { audio.reloadClick('release', def.id); this.reloadStage++; }
      if (this.reloadStage === 2 && state.refilled) { audio.reloadClick('seat', def.id); this.reloadStage++; }
      if (this.reloadStage === 3 && 1 - remaining >= RELOAD.rack) { audio.reloadClick('rack', def.id); this.reloadStage++; }
      return;
    }
    if (state.cooldown > 0 || player.switchTimer > 0 || (!melee && !state.mag)) return;
    const manual = input.firePressed || ((def.automatic || melee) && input.fireDown);
    if (!manual && !auto) return;
    const yaw = player.yaw + player.punchY, pitch = player.pitch + player.punchP;
    lookDir(yaw, pitch, this.direction);
    if (!manual && this.trace(def.range) === 0) return;

    const stab = melee && input.adsDown;
    state.cooldown = stab ? 0.65 : def.fireInterval;
    state.lastFire = time;
    const { x, z } = player.pos;
    const y = player.pos.y + player.eye;
    audio.gunshot(x, y, z, def.id, true);
    view.kickFire();
    if (melee) {
      this.slash(x, y, z, stab ? 78 : def.range, stab ? 101 : def.damage, stab ? 0.9 : 0.73);
      return;
    }
    state.mag--;
    const kick = def.pattern[Math.min(state.sprayIndex, def.pattern.length - 1)]!;
    const spread = weaponSpread(def, player.speed, def.maxSpeed, player.onGround, player.crouching, state.sprayIndex)
      * (1 - player.ads * 0.55);
    state.sprayIndex++;
    this.placeMuzzle();
    const m = this.muzzle, dir = this.direction, effects = this.ctx.effects;
    if (!def.suppressed) effects.spawnBarrelSmoke(m.x, m.y, m.z, dir.x, dir.y, dir.z);
    if (def.id !== 'rail') effects.spawnBrass(m.x, m.y, m.z, Math.cos(yaw), -Math.sin(yaw));
    lookDir(yaw + (rand() * 2 - 1) * spread, pitch + (rand() * 2 - 1) * spread, dir);
    const limit = def.pierce ?? 1;
    const hitCount = Math.min(this.trace(def.range), limit);
    for (let n = 0; n < hitCount; n++) this.damage(this.hits[n]!, def.damage * (1 - 0.12 * n));
    const wall = this.world;
    const end = hitCount === limit ? this.hits[hitCount - 1]! : wall;
    if (end === wall && wall.hit) effects.spawnImpact(wall.px, wall.py, wall.pz, wall.nx, wall.ny, wall.nz);
    effects.spawnTracer(m.x, m.y, m.z, end.px, end.py, end.pz, def.id === 'rail' ? 0xefb50e : 0xffe08a);
    player.punchP += kick.p * def.punchScale * 0.012;
    player.punchY += kick.y * def.punchScale * 0.012;
  }

  private slash(x: number, y: number, z: number, range: number, power: number, arc: number): void {
    const d = this.direction, hit = this.target;
    for (const bot of this.ctx.bots) {
      if (!bot.active || !bot.alive) continue;
      const dx = bot.pos.x - x, dz = bot.pos.z - z;
      const dy = clamp(y, bot.pos.y + 10, bot.pos.y + bot.height * 0.8) - y;
      const distance = Math.hypot(dx, dy, dz);
      if (distance > range || dx * d.x + dy * d.y + dz * d.z < distance * arc) continue;
      if (!losClear(x, y, z, x + dx, y + dy, z + dz, this.ctx.brushes)) continue;
      hit.actorId = bot.id; hit.group = 'chest'; hit.core = false; hit.dist = distance;
      hit.px = x + dx; hit.py = y + dy; hit.pz = z + dz;
      this.damage(hit, power);
    }
  }

  private placeMuzzle(): void {
    const cam = this.ctx.renderer.camera;
    this.ctx.view.getMuzzleNdc(this.muzzle);
    this.muzzle.z = 0.35;
    this.muzzle.unproject(cam);
  }

  private trace(range: number): number {
    const { player, brushes, bots } = this.ctx;
    const d = this.direction, w = this.world;
    const x = player.pos.x, y = player.pos.y + player.eye, z = player.pos.z;
    if (!raycastWorld(x, y, z, d.x, d.y, d.z, range, brushes, w)) {
      w.dist = range;
      w.px = x + d.x * range; w.py = y + d.y * range; w.pz = z + d.z * range;
    }
    let count = 0;
    for (const bot of bots) {
      if (!bot.active || !bot.alive) continue;
      const hit = this.hits[count]!;
      if (!raycastActor(x, y, z, d.x, d.y, d.z, w.dist, bot.id, bot.pos.x, bot.pos.y, bot.pos.z, bot.height, hit)) continue;
      let j = count++;
      while (j > 0 && this.hits[j - 1]!.dist > hit.dist) {
        this.hits[j] = this.hits[j - 1]!;
        j--;
      }
      this.hits[j] = hit;
    }
    return count;
  }

  private damage(hit: ActorHit, base: number): void {
    const { player, bots, effects, hud, renderer, audio } = this.ctx;
    const bot = bots[hit.actorId]!;
    if (bot.isDead) return;
    const head = hit.group === 'head';
    const amount = playerShotDamage(base, player.weapon, hit.dist, hit.group) * player.damageScale * (hit.core ? 1.65 : 1);
    const killed = bot.applyDamage(amount, this.direction.x, this.direction.z);
    player.damageDealt += amount;
    renderer.flashBot(bot.id, head || hit.core);
    hud.flashHit(killed, head);
    effects.spawnPopup(hit.px, hit.py + 8, hit.pz, amount, head || hit.core, `−${Math.round(amount)}${hit.core ? ' CORE' : ''}`);
    effects.spawnBlood(hit.px, hit.py, hit.pz, this.direction.x, 0.2, this.direction.z);
    if (head) audio.headshot();
    else audio.bodyHit();
    if (killed) this.ctx.kill(bot, head);
  }

  enemyFire(bot: Bot, round: number, shot: NonNullable<ReturnType<Bot['tick']>>): void {
    const { audio, player, brushes, view, effects } = this.ctx;
    const { originX: x, originY: y, originZ: z, dirX: dx, dirY: dy, dirZ: dz } = shot;
    audio.gunshot(x, y, z, bot.weapon, false);
    const w = this.world, h = this.target;
    const wall = raycastWorld(x, y, z, dx, dy, dz, 4096, brushes, w);
    const hit = raycastActor(x, y, z, dx, dy, dz, wall ? w.dist : 4096, 99,
      player.pos.x, player.pos.y, player.pos.z, player.height, h);
    if (hit && player.alive && !player.damageGrace) {
      const dmg = enemyShotDamage(bot.kind, round, bot.weapon, h.dist, h.group);
      if (player.applyDamage(dmg, x, z)) {
        player.killerId = bot.id;
        bot.kills++;
      }
      bot.damageDealt += dmg;
      audio.hurt(h.group === 'head');
      view.flinchHit();
    } else if (!hit && wall) {
      effects.spawnImpact(w.px, w.py, w.pz, w.nx, w.ny, w.nz);
    }
    const dist = hit ? h.dist : wall ? w.dist : 1400;
    effects.spawnTracer(x, y, z, x + dx * dist, y + dy * dist, z + dz * dist, 0xff7857);
  }
}
