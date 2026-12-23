import { TICK_DT } from '../game/constants.ts';
import { ArenaStep, restorePlayer } from '../game/engine/arenaStep.ts';
import { clamp } from '../game/engine/math.ts';
import type { Player } from '../game/entities/player.ts';
import { WEAPON_IDS, type World } from '../game/types.ts';
import { emptyInput, type InputMsg, type SelfSnap } from './protocol.ts';

const HISTORY = 256;
const SNAP_DISTANCE = 40; // one metre

/** Simulation state is corrected immediately. Only the camera absorbs small
 * visual errors; neither collision nor a replayed shot ever uses the offset. */
export class Prediction {
  private readonly history = Array.from({ length: HISTORY }, emptyInput);
  private readonly step = new ArenaStep();
  private seq = 0;
  private life = -1;
  private time = 0;
  private readonly player: Player;
  private moving = false;
  private combat = false;
  private ack = 0;
  readonly offset = { x: 0, y: 0, z: 0 };
  corrections = 0;
  snaps = 0;

  constructor(player: Player) { this.player = player; }

  get pending(): number { return this.seq - this.ack; }

  reset(): void {
    this.life = -1;
    this.seq = this.ack = this.corrections = this.snaps = 0;
    this.offset.x = this.offset.y = this.offset.z = 0;
  }

  begin(): InputMsg {
    const cmd = this.history[++this.seq % HISTORY]!;
    cmd.seq = this.seq;
    cmd.life = this.life;
    return cmd;
  }

  predict(cmd: InputMsg, world: World): boolean {
    // Match quantization at both ends before the first physics step.
    cmd.mx = Math.round(clamp(cmd.mx, -1, 1) * 127) / 127;
    cmd.mz = Math.round(clamp(cmd.mz, -1, 1) * 127) / 127;
    cmd.yaw = Math.fround(cmd.yaw % (2 * Math.PI));
    cmd.pitch = Math.fround(cmd.pitch);
    this.time += TICK_DT;
    return this.step.run(this.player, cmd, world, this.time, this.moving, this.combat);
  }

  reconcile(f: SelfSnap, timeMs: number, moving: boolean, world: World, combat = moving): boolean {
    const p = this.player, offset = this.offset;
    const fresh = this.life !== f.life || this.seq - f.ack >= HISTORY || f.ack > this.seq;
    const x = p.pos.x, y = p.pos.y, z = p.pos.z;
    const yaw = p.yaw, pitch = p.pitch;
    const step = p.stepOffset, distance = p.stepDistance;
    this.moving = moving;
    this.combat = combat;
    this.ack = f.ack;
    this.time = timeMs / 1000;
    if (fresh) {
      this.life = f.life;
      this.seq = f.ack;
      p.maxHealth = 100;
      p.reloadScale = p.damageScale = 1;
      p.primary = p.stash = null;
      for (const id of WEAPON_IDS) p.owned[id] = id === 'knife';
      p.lastHurt = p.hurtFlash = p.stepOffset = p.stepDistance = 0;
    }
    restorePlayer(p, f);
    if (fresh || !f.alive) {
      offset.x = offset.y = offset.z = 0;
      return fresh;
    }
    for (let n = f.ack + 1; n <= this.seq; n++) {
      this.time += TICK_DT;
      this.step.run(p, this.history[n % HISTORY]!, world, this.time, moving, combat);
    }
    // Preserve look sampled since the latest 128 Hz command and do not emit
    // footsteps, recoil feedback or viewmodel effects twice during replay.
    p.yaw = yaw; p.pitch = pitch;
    p.stepOffset = step; p.stepDistance = distance;
    const dx = x - p.pos.x, dy = y - p.pos.y, dz = z - p.pos.z;
    const delta = Math.hypot(dx, dy, dz);
    if (delta > 0.5) this.corrections++;
    if (delta > SNAP_DISTANCE) {
      this.snaps++;
      offset.x = offset.y = offset.z = 0;
    } else {
      offset.x += dx; offset.y += dy; offset.z += dz;
    }
    return false;
  }

  smooth(dt: number): void {
    const decay = Math.exp(-26 * dt);
    this.offset.x *= decay;
    this.offset.y *= decay;
    this.offset.z *= decay;
  }
}
