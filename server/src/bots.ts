import { losClear } from '../../src/game/engine/collision.ts';
import { angDelta, clamp, lerp } from '../../src/game/engine/math.ts';
import { CATALOG, defaultOutfit, DYES, itemsIn, NONE, SLOTS, TONES, type Outfit } from '../../src/game/cosmetics/catalog.ts';
import type { Player } from '../../src/game/entities/player.ts';
import { battleNav, findPath, nearestWaypoint, type ArenaMap } from '../../src/game/maps/map.ts';
import { FREE_PRIMARIES } from '../../src/game/modes.ts';
import { SECONDARY_IDS, WEAPON_IDS, type TeamId, type WeaponId } from '../../src/game/types.ts';
import { emptyInput } from '../../src/net/protocol.ts';

/** What a bot may know about anybody on the map, itself included. */
export interface Body {
  readonly id: number;
  readonly player: Player;
  readonly connected: boolean;
  team: TeamId;
}
export interface BotView {
  readonly map: ArenaMap;
  readonly bodies: readonly (Body | null)[];
  hostile(a: Body, b: Body): boolean;
  ready(power: number): boolean;
}

/** Nobody else may use these, so a name always belongs to one side of the label. */
export const BOT_NAMES = [
  'Rook', 'Vesper', 'Tango', 'Onyx', 'Marlow', 'Kestrel', 'Juno', 'Brick', 'Saffron', 'Dex', 'Halcyon', 'Moxie',
  'Atlas', 'Pip', 'Cinder', 'Ravi', 'Echo', 'Bishop', 'Nova', 'Tuck', 'Isla', 'Gauge', 'Milo', 'Wren',
];
/** The distance each gun is happiest at, and where it stops being worth a round. */
const RANGE: Record<WeaponId, [near: number, far: number, reach: number]> = {
  smg: [120, 320, 640], mpx: [140, 380, 760], rifle: [220, 560, 1150], m4: [220, 580, 1150], vulcan: [180, 480, 960],
  pistol: [160, 420, 700], g18: [100, 280, 520], deagle: [240, 560, 900], rail: [320, 900, 2400], knife: [0, 40, 88],
};
const THINK = 0.1;
const pick = <T>(list: readonly T[]): T => list[Math.floor(Math.random() * list.length)]!;
const between = (a: number, b: number): number => a + Math.random() * (b - a);

/** Bots advertise the wardrobe: most of them wear something from the shop. */
function dress(): Outfit {
  const outfit = defaultOutfit();
  outfit.tone = Math.floor(Math.random() * TONES.length);
  outfit.dye = Math.floor(Math.random() * DYES.length);
  outfit.hair = pick(itemsIn('hair')).id;
  for (const slot of SLOTS) {
    if (slot === 'hair' || Math.random() < (slot === 'back' ? 0.6 : 0.35)) continue;
    outfit[slot] = pick(itemsIn(slot)).id;
  }
  if (Math.random() < 0.3) outfit.face = NONE;
  const skins = CATALOG.filter(item => item.slot === 'skin');
  for (const gun of WEAPON_IDS) if (Math.random() < 0.6) outfit.skins[gun] = pick(skins).id;
  return outfit;
}

export function recruit(taken: ReadonlySet<string>) {
  const free = BOT_NAMES.filter(name => !taken.has(name));
  return {
    callsign: pick(free.length ? free : BOT_NAMES), outfit: dress(), level: Math.floor(between(1, 40)),
    primary: pick(FREE_PRIMARIES), secondary: pick(SECONDARY_IDS), skill: between(0.12, 0.6),
  };
}

/** Plays through the same input commands as a person: same guns, spread, recoil,
 * reloads and movement. It only decides what to press. */
export class BotBrain {
  readonly cmd = emptyInput();
  skill: number;
  private yaw = 0;
  private pitch = 0;
  private nextThink = 0;
  private target: Body | null = null;
  private visible = false;
  private noticed = 0;
  private lastSeen = -9;
  private alertUntil = 0;
  private readonly memory = { x: 0, y: 0, z: 0, fresh: false };
  // Aim wanders around the target instead of locking onto it.
  private errX = 0;
  private errY = 0;
  private wantX = 0;
  private wantY = 0;
  private nextWobble = 0;
  private aimHead = false;
  private covered = false;
  private lastHit = 0;
  private pushUntil = 0;
  private burstEnd = 0;
  private restEnd = 0;
  private nextClick = 0;
  // Navigation.
  private readonly path: number[] = [];
  private leg = 0;
  private replan = 0;
  private strafe = 1;
  private nextStrafe = 0;
  private crouchUntil = 0;
  private jumpAt = Infinity;
  private nextHop = 0;
  private stuck = 0;
  private lastX = 0;
  private lastZ = 0;
  private detour = 0;

  constructor(skill: number) { this.skill = skill; }

  spawn(me: Body, now: number): void {
    this.yaw = this.cmd.yaw = me.player.yaw;
    this.cmd.pitch = 0;
    this.pitch = this.errX = this.errY = this.stuck = 0;
    this.target = null;
    this.visible = this.memory.fresh = false;
    this.path.length = this.leg = 0;
    this.replan = this.crouchUntil = this.detour = 0;
    this.jumpAt = Infinity;
    this.nextThink = now + Math.random() * THINK;
    this.nextHop = now + between(0.6, 2);
    this.lastX = me.player.pos.x; this.lastZ = me.player.pos.z;
  }

  landed(now: number): void { this.lastHit = now; }

  /** A shot nearby, or one that landed. */
  alert(x: number, y: number, z: number, now: number, hurt: boolean): void {
    if (hurt) this.alertUntil = now + 2;
    if (this.visible) return;
    this.memory.x = x; this.memory.y = y; this.memory.z = z;
    if (!this.memory.fresh || hurt) this.replan = 0;
    this.memory.fresh = true;
  }

  tick(view: BotView, me: Body, now: number, dt: number): void {
    const cmd = this.cmd;
    cmd.fire = cmd.jump = cmd.reload = cmd.crouch = cmd.ads = cmd.walk = false;
    cmd.slot = 0;
    cmd.mx = cmd.mz = 0;
    if (!me.player.alive) return;
    if (now >= this.nextThink) {
      this.nextThink = now + THINK;
      this.look(view, me, now);
      this.plan(view, me, now);
    }
    this.handleGuns(me, now);
    if (this.visible && this.target && now >= this.pushUntil) this.fight(view, me, this.target, now, dt);
    else this.travel(view, me, now, dt);
    if (now >= this.jumpAt) { cmd.jump = true; this.jumpAt = Infinity; }
    if (now < this.crouchUntil) cmd.crouch = true;
    cmd.yaw = this.yaw;
    cmd.pitch = this.pitch;
  }

  private look(view: BotView, me: Body, now: number): void {
    const p = me.player, eye = p.pos.y + p.eye, { brushes } = view.map;
    const alert = now < this.alertUntil;
    let best: Body | null = null, bestScore = Infinity, covered = false;
    for (const other of view.bodies) {
      if (!other || other === me || !other.connected || !other.player.alive || !view.hostile(me, other)) continue;
      const q = other.player, dx = q.pos.x - p.pos.x, dz = q.pos.z - p.pos.z, dist = Math.hypot(dx, dz);
      const bearing = Math.abs(angDelta(this.yaw, Math.atan2(-dx, -dz)));
      if (other !== this.target && !alert && dist > 150 && bearing > 1.15) continue;
      const chest = q.pos.y + q.height * 0.65;
      const open = losClear(p.pos.x, eye, p.pos.z, q.pos.x, chest, q.pos.z, brushes);
      if (!open && !losClear(p.pos.x, eye, p.pos.z, q.pos.x, q.pos.y + q.eye, q.pos.z, brushes)) continue;
      const score = dist * (1 + bearing * 0.4) * (other === this.target ? 0.6 : 1) + (q.spawnProtect > 0 ? 600 : 0);
      if (score < bestScore) { best = other; bestScore = score; covered = !open; }
    }
    this.covered = covered;
    if (best) {
      if (best !== this.target || !this.visible) {
        this.noticed = now + lerp(0.7, 0.22, this.skill) * between(0.8, 1.3) * (alert ? 0.75 : 1);
        this.aimHead = Math.random() < this.skill * 0.22;
        this.errX = between(-1, 1) * 0.2; this.errY = between(-1, 1) * 0.08;
        this.lastHit = now;
      } else if (now - this.lastHit > 2.6 && best.player.spawnProtect <= 0) {
        // Shooting from here isn't working. Go and get a better angle.
        this.lastHit = now;
        this.pushUntil = now + between(0.7, 1.4);
        this.memory.fresh = true;
        this.replan = 0;
      }
      this.target = best;
      this.visible = true;
      this.lastSeen = now;
      const at = best.player.pos;
      this.memory.x = at.x; this.memory.y = at.y; this.memory.z = at.z;
      this.memory.fresh = true;
    } else {
      if (this.visible) this.replan = 0; // chase
      this.visible = false;
      if (now - this.lastSeen > 4) this.target = null;
    }
  }

  private handleGuns(me: Body, now: number): void {
    const p = me.player, def = p.def, gun = p.state, cmd = this.cmd;
    const calm = now - this.lastSeen;
    if (def.slot === 1 && !gun.mag && p.owned[p.secondary] && (this.visible && this.skill > 0.35 || !gun.reserve)) {
      if (p.weapons[p.secondary].mag) cmd.slot = 2;
    } else if (def.slot !== 1 && p.primary && p.owned[p.primary]) {
      const main = p.weapons[p.primary];
      if (main.mag + main.reserve && (calm > 1 || !gun.mag)) cmd.slot = 1;
    }
    if (!cmd.slot && def.id !== 'knife' && !gun.mag && !gun.reserve) cmd.slot = 3;
    if (calm > 1.1 && def.id !== 'knife' && gun.mag < def.magSize * 0.55) cmd.reload = true;
  }

  private fight(view: BotView, me: Body, target: Body, now: number, dt: number): void {
    const p = me.player, q = target.player, cmd = this.cmd, skill = this.skill;
    // People react to where somebody was a moment ago.
    const lag = lerp(0.13, 0.03, skill);
    const dx = q.pos.x - q.vel.x * lag - p.pos.x, dz = q.pos.z - q.vel.z * lag - p.pos.z;
    const dist = Math.hypot(dx, dz) || 1;
    const dy = q.pos.y + q.height * (this.aimHead || this.covered ? 0.89 : 0.53) - (p.pos.y + p.eye);
    if (now >= this.nextWobble) {
      this.nextWobble = now + between(0.12, 0.3);
      const across = Math.abs((q.vel.x - p.vel.x) * dz - (q.vel.z - p.vel.z) * dx) / (dist * dist);
      const settle = 1 + 1.1 * clamp(1 - (now - this.noticed) / 0.8, 0, 1);
      const amount = lerp(0.14, 0.034, skill) * settle * (1 + Math.min(1.2, across * 0.5));
      this.wantX = (Math.random() + Math.random() - 1) * amount;
      this.wantY = (Math.random() + Math.random() - 1) * amount * 0.4;
    }
    const blend = Math.min(1, dt * 9);
    this.errX += (this.wantX - this.errX) * blend;
    this.errY += (this.wantY - this.errY) * blend;
    const control = lerp(0.25, 0.8, skill);
    const trueYaw = Math.atan2(-dx, -dz), truePitch = Math.atan2(dy, dist);
    this.turn(trueYaw + this.errX - p.punchY * control, truePitch + this.errY - p.punchP * control, lerp(5, 11, skill), lerp(9, 17, skill), dt);

    const [near, far, reach] = RANGE[p.weapon];
    const off = Math.max(Math.abs(angDelta(this.yaw + p.punchY, trueYaw)), Math.abs(this.pitch + p.punchP - truePitch) * 0.6);
    if (now > this.noticed && dist < reach && off < Math.atan(26 / dist) + 0.03 && q.spawnProtect <= 0) this.trigger(p, now, dist);
    cmd.ads = p.weapon !== 'knife' && dist > 330 && skill > 0.3;

    // Hold the gun's favourite range, and never stand still.
    if (now >= this.nextStrafe) {
      this.nextStrafe = now + between(0.35, 1.05);
      if (Math.random() < 0.7) this.strafe = -this.strafe;
      if (Math.random() < 0.2 + skill * 0.2 && dist > 120) this.jumpAt = now + between(0, 0.2);
      else if (Math.random() < skill * 0.3) this.crouchUntil = now + between(0.25, 0.7);
    }
    const advance = dist > far ? 1 : dist < near ? -0.8 : 0.12;
    const fx = dx / dist, fz = dz / dist;
    let wx = fx * advance - fz * this.strafe * 0.85, wz = fz * advance + fx * this.strafe * 0.85;
    const n = Math.hypot(wx, wz) || 1;
    wx /= n; wz /= n;
    const y = p.pos.y + 24;
    if (!losClear(p.pos.x, y, p.pos.z, p.pos.x + wx * 46, y, p.pos.z + wz * 46, view.map.brushes)) {
      this.strafe = -this.strafe;
      this.nextStrafe = now + 0.5;
    }
    this.steer(wx, wz);
  }

  private trigger(p: Player, now: number, dist: number): void {
    const def = p.def;
    if (def.automatic) {
      if (now >= this.restEnd) {
        this.burstEnd = now + between(0.2, 0.6) * (dist < 260 ? 1.5 : 1);
        this.restEnd = this.burstEnd + between(0.18, 0.5) * (1.5 - this.skill);
      }
      this.cmd.fire = now < this.burstEnd;
    } else if (now >= this.nextClick) {
      this.cmd.fire = true;
      this.nextClick = now + Math.max(def.fireInterval, 0.15) + between(0.03, 0.22) * (1.4 - this.skill);
    }
  }

  private plan(view: BotView, me: Body, now: number): void {
    if (this.visible && this.target && now >= this.pushUntil && Math.random() < 0.9) return;
    if (this.leg < this.path.length && now < this.replan) return;
    const p = me.player, { map } = view, { points, edges } = battleNav(map.id);
    let gx = 0, gy = 0, gz = 0, best = -Infinity;
    const consider = (x: number, y: number, z: number, worth: number) => {
      const score = worth * between(0.7, 1.3) - Math.hypot(x - p.pos.x, z - p.pos.z) / (map.half * 1.6);
      if (score > best) { best = score; gx = x; gy = y; gz = z; }
    };
    if (this.memory.fresh) {
      consider(this.memory.x, this.memory.y, this.memory.z, 1.9);
      this.memory.fresh = false;
    }
    map.powers.forEach((spot, i) => {
      if (!view.ready(i)) return;
      const worth = spot.kind === 'health' ? (p.health < 70 ? 2.2 - p.health / 60 : -1)
        : spot.kind === 'armor' ? (p.armor < 60 ? 0.9 : -1) : spot.kind === 'speed' ? 0.6 : 1.1;
      consider(spot.x, spot.y, spot.z, worth);
    });
    // Drift toward the action, so a small room never turns into hide and seek.
    let close: Body | null = null, closest = Infinity;
    for (const other of view.bodies) {
      if (!other || other === me || !other.player.alive || !view.hostile(me, other)) continue;
      const d = Math.hypot(other.player.pos.x - p.pos.x, other.player.pos.z - p.pos.z);
      if (d < closest) { close = other; closest = d; }
    }
    if (close) consider(close.player.pos.x + between(-190, 190), close.player.pos.y, close.player.pos.z + between(-190, 190), 1.25);
    const anywhere = pick(points);
    consider(anywhere.x, anywhere.y, anywhere.z, 0.75);
    const from = nearestWaypoint(points, p.pos.x, p.pos.z, p.pos.y);
    findPath(points, edges, from, nearestWaypoint(points, gx, gz, gy), this.path);
    this.leg = this.path.length > 1 ? 1 : 0;
    this.replan = now + between(2.5, 5);
  }

  private travel(view: BotView, me: Body, now: number, dt: number): void {
    const p = me.player, { points } = battleNav(view.map.id), { pads } = view.map;
    while (this.leg < this.path.length) {
      const next = points[this.path[this.leg]!]!;
      if (Math.hypot(next.x - p.pos.x, next.z - p.pos.z) > 28 || Math.abs(next.y - p.pos.y) > 46) break;
      this.leg++;
    }
    const at = points[this.path[this.leg]!];
    if (!at) { this.replan = 0; this.turn(this.yaw, 0, 3, 5, dt); return; }
    let x = at.x, z = at.z;
    const before = points[this.path[Math.max(0, this.leg - 1)]!]!;
    // Neighbours are at most a diagonal apart. Anything further is a jump pad.
    if (Math.hypot(at.x - before.x, at.z - before.z) > 80) {
      if (!p.onGround) { this.turn(Math.atan2(p.pos.x - at.x, p.pos.z - at.z), -0.2, 4, 6, dt); return; }
      const pad = pads.reduce((a, b) =>
        Math.hypot(a.x - before.x, a.z - before.z) <= Math.hypot(b.x - before.x, b.z - before.z) ? a : b);
      x = pad.x; z = pad.z;
    } else {
      // Cut corners whenever the ground ahead is level and clear for the full body.
      for (let i = Math.min(this.path.length - 1, this.leg + 3); i > this.leg; i--) {
        const far = points[this.path[i]!]!;
        if (Math.abs(far.y - p.pos.y) > 6 || !this.clear(view, p, far.x, far.z)) continue;
        x = far.x; z = far.z;
        break;
      }
      if (at.y - p.pos.y > 20 && p.onGround && Math.hypot(at.x - p.pos.x, at.z - p.pos.z) < 84) this.cmd.jump = true;
    }
    let dx = x - p.pos.x, dz = z - p.pos.z;
    const n = Math.hypot(dx, dz) || 1;
    dx /= n; dz /= n;
    const heading = Math.atan2(-dx, -dz);
    this.turn(heading, 0, lerp(4, 7, this.skill), 7, dt);

    // Slide-hop down the open lanes, as anybody would.
    if (now >= this.nextHop && p.onGround && n > 150 && Math.abs(angDelta(this.yaw, heading)) < 0.25 && at.y - p.pos.y < 6) {
      this.nextHop = now + between(0.9, 2.6) * (1.6 - this.skill);
      this.crouchUntil = now + 0.16;
      this.jumpAt = now + 0.18;
    }
    this.stuck += dt;
    if (Math.hypot(p.pos.x - this.lastX, p.pos.z - this.lastZ) > 26) {
      this.lastX = p.pos.x; this.lastZ = p.pos.z;
      this.stuck = 0;
    } else if (this.stuck > 0.7) {
      this.stuck = 0.2;
      this.detour = now + 0.35;
      this.strafe = -this.strafe;
      this.replan = now + 0.4;
      this.jumpAt = now;
    }
    if (now < this.detour) this.steer(dx * 0.3 - dz * this.strafe, dz * 0.3 + dx * this.strafe);
    else this.steer(dx, dz);
  }

  private clear(view: BotView, p: Player, x: number, z: number): boolean {
    const dx = x - p.pos.x, dz = z - p.pos.z, n = Math.hypot(dx, dz) || 1;
    const sx = -dz / n * 19, sz = dx / n * 19, y = p.pos.y + 20;
    return losClear(p.pos.x + sx, y, p.pos.z + sz, x + sx, y, z + sz, view.map.brushes)
      && losClear(p.pos.x - sx, y, p.pos.z - sz, x - sx, y, z - sz, view.map.brushes);
  }

  private turn(yaw: number, pitch: number, speed: number, gain: number, dt: number): void {
    const step = speed * dt, pull = Math.min(1, gain * dt);
    this.yaw = Math.atan2(Math.sin(this.yaw), Math.cos(this.yaw));
    this.yaw += clamp(angDelta(this.yaw, yaw) * pull, -step, step);
    this.pitch = clamp(this.pitch + clamp((pitch - this.pitch) * pull, -step, step), -1.4, 1.4);
  }

  /** World direction to stick direction. */
  private steer(wx: number, wz: number): void {
    const s = Math.sin(this.yaw), c = Math.cos(this.yaw);
    this.cmd.mz = clamp(-wx * s - wz * c, -1, 1);
    this.cmd.mx = clamp(wx * c - wz * s, -1, 1);
  }
}
