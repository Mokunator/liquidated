import { RESPAWN_TIME } from '../../src/game/constants.ts';
import type { ArenaStep } from '../../src/game/engine/arenaStep.ts';
import { losClear, makeRayHit, raycastWorld } from '../../src/game/engine/collision.ts';
import { clamp, lookDir } from '../../src/game/engine/math.ts';
import { applyDamage } from '../../src/game/entities/combat.ts';
import { makeActorHit, raycastActor } from '../../src/game/entities/hitboxes.ts';
import { DOUBLE_DAMAGE, type Player } from '../../src/game/entities/player.ts';
import type { Brush, TeamId } from '../../src/game/types.ts';
import { playerShotDamage } from '../../src/game/weapons/ballistics.ts';
import { emptyEvent, MAX_REWIND_MS, SEATS, SERVER_HZ, type CombatEvent, type InputMsg } from '../../src/net/protocol.ts';

const pose = () => ({ t: 0, x: 0, y: 0, z: 0, height: 0, protected: false });
const SAMPLES = Math.ceil(MAX_REWIND_MS * SERVER_HZ / 1000) + 3;

/** A ring per life: never rewind an actor through a death or team change. */
export class PoseHistory {
  private readonly poses = Array.from({ length: SAMPLES }, pose);
  private readonly result = pose();
  private count = 0;

  clear(): void { this.count = 0; }

  push(t: number, p: Player): void {
    const s = this.poses[this.count++ % SAMPLES]!;
    s.t = t; s.x = p.pos.x; s.y = p.pos.y; s.z = p.pos.z;
    s.height = p.height; s.protected = p.spawnProtect > 0;
  }

  sample(t: number) {
    let next = this.poses[(this.count - 1) % SAMPLES];
    if (!next) return null;
    const lower = Math.max(0, this.count - SAMPLES);
    for (let n = this.count - 1; n >= lower; n--) {
      const prev = this.poses[n % SAMPLES]!;
      if (prev.t > t) { next = prev; continue; }
      if (prev.protected) return null;
      if (prev === next || prev.t === next.t) return prev;
      const a = (t - prev.t) / (next.t - prev.t), out = this.result;
      out.x = prev.x + (next.x - prev.x) * a;
      out.y = prev.y + (next.y - prev.y) * a;
      out.z = prev.z + (next.z - prev.z) * a;
      out.height = prev.height + (next.height - prev.height) * a;
      return out;
    }
    return null;
  }
}

export interface Target {
  readonly id: number;
  life: number;
  team: TeamId;
  readonly player: Player;
  readonly history: PoseHistory;
  connected: boolean;
  rtt: number;
  /** Bots live on the server and see the present, so nothing is rewound for them. */
  readonly bot?: boolean;
}

/** Tracers are sent as compact map coordinates. Cut a miss short along its own
 * line rather than letting one axis clip and bend it. */
const HORIZON = 2040;
function reach(o: number, d: number, dist: number): number {
  return Math.abs(o + d * dist) <= HORIZON ? dist : (HORIZON - Math.sign(d) * o) / Math.abs(d);
}

export function rewindMs(rtt: number, interpolation: number): number {
  // The rendered state was already one downstream trip old at the shooter.
  return Math.min(MAX_REWIND_MS, Math.max(0, rtt) + clamp(interpolation, 40, 80));
}

export class ArenaCombat {
  private readonly teams: boolean;
  private readonly dir = { x: 0, y: 0, z: 0 };
  private readonly wall = makeRayHit();
  private readonly hits = Array.from({ length: SEATS }, makeActorHit);
  private readonly damage = { applied: 0, killed: false };
  private readonly event = emptyEvent();

  constructor(teams = true) { this.teams = teams; }

  hostile(a: { id: number; team: TeamId }, b: { id: number; team: TeamId }): boolean {
    return a.id !== b.id && (!this.teams || a.team !== b.team);
  }

  /** Only the validated input direction comes from the page. Eye position,
   * obstruction, spread, range, ammo, victim and damage all come from Node. */
  fire<T extends Target>(shooter: T, slots: readonly (T | null)[], cmd: InputMsg, step: ArenaStep,
    brushes: readonly Brush[], t: number, round: number, emit: (event: CombatEvent, victim: T | null) => void): number {
    const p = shooter.player, def = p.def;
    const blade = def.id === 'knife', stab = blade && cmd.ads;
    const range = stab ? 78 : def.range;
    const d = this.dir, w = this.wall;
    lookDir(step.yaw + (Math.random() * 2 - 1) * step.spread,
      step.pitch + (Math.random() * 2 - 1) * step.spread, d);
    const x = p.pos.x, y = p.pos.y + p.eye, z = p.pos.z;
    const limit = raycastWorld(x, y, z, d.x, d.y, d.z, range, brushes, w) ? w.dist : range;
    const viewTime = shooter.bot ? t : t - rewindMs(shooter.rtt, cmd.interpolation);
    let count = 0;
    for (const target of slots) {
      if (!target || !this.hostile(shooter, target) || !target.connected ||
          !target.player.alive || target.player.spawnProtect > 0) continue;
      const pose = target.history.sample(viewTime);
      if (!pose) continue;
      const h = this.hits[count]!;
      if (blade) {
        const dx = pose.x - x, dz = pose.z - z;
        const dy = clamp(y, pose.y + 10, pose.y + pose.height * 0.8) - y;
        const dist = Math.hypot(dx, dy, dz);
        if (dist > range || dx * d.x + dy * d.y + dz * d.z < dist * (stab ? 0.9 : 0.73) ||
            !losClear(x, y, z, pose.x, y + dy, pose.z, brushes)) continue;
        h.actorId = target.id; h.group = 'chest'; h.dist = dist;
        h.px = pose.x; h.py = y + dy; h.pz = pose.z;
      } else if (!raycastActor(x, y, z, d.x, d.y, d.z, limit, target.id,
        pose.x, pose.y, pose.z, pose.height, h)) continue;
      let i = count++;
      while (i && this.hits[i - 1]!.dist > h.dist) {
        this.hits[i] = this.hits[i - 1]!;
        i--;
      }
      this.hits[i] = h;
    }
    const e = this.event;
    e.round = round; e.attacker = shooter.id; e.life = shooter.life;
    e.weapon = def.id;
    e.ox = x; e.oy = y; e.oz = z;
    let kills = 0;
    for (let i = 0; i < Math.max(1, Math.min(count, def.pierce ?? 1)); i++) {
      e.id++; e.continuation = i !== 0;
      e.damage = e.medals = e.multi = e.streak = 0; e.killed = e.headshot = false;
      e.victim = -1; e.victimLife = 0;
      let victim: T | null = null;
      if (!count) {
        const far = Math.min(reach(x, d.x, limit), reach(y, d.y, limit), reach(z, d.z, limit));
        e.tx = x + d.x * far; e.ty = y + d.y * far; e.tz = z + d.z * far;
      } else {
        const h = this.hits[i]!, target = victim = slots[h.actorId]!;
        e.victim = target.id; e.victimLife = target.life;
        e.tx = h.px; e.ty = h.py; e.tz = h.pz;
        e.headshot = h.group === 'head';
        // Gauntlet's damage grace and weak-core multiplier are PvE only.
        const dmg = playerShotDamage((stab ? 101 : def.damage) * (1 - 0.12 * i), def.id, h.dist, h.group)
          * (p.double > 0 ? DOUBLE_DAMAGE : 1);
        const result = applyDamage(target.player, dmg, this.damage);
        e.damage = result.applied;
        p.damageDealt += result.applied;
        if (result.killed) {
          e.killed = true;
          p.kills++; kills++;
          if (e.headshot) p.headshots++;
          const q = target.player;
          q.respawn = RESPAWN_TIME;
          q.vel.x = q.vel.y = q.vel.z = 0;
          q.ads = q.speedy = q.double = 0;
          target.history.clear();
        }
      }
      emit(e, victim);
    }
    return kills;
  }
}
