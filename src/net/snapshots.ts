import { angDelta, clamp, lerp } from '../game/engine/math.ts';
import { decodeSnapshot } from './binary.ts';
import { emptySnapshot, SEATS, SERVER_HZ, SNAPSHOT_HZ, type FighterSnap, type SnapshotMsg } from './protocol.ts';

const INTERVAL = 1000 / SNAPSHOT_HZ;
const HISTORY = 12;

// A remote pose never needs another player's inventories or weapon clocks.
// Keep the sampled buffer independent of the ring even when the cursor wraps.
export type RemotePose = Pick<FighterSnap, 'id' | 'life' | 'team' | 'active' | 'connected' | 'alive' |
  'onGround' | 'sliding' | 'speedy' | 'double' | 'health' | 'weapon' | 'ads' | 'respawn' | 'spawnProtect' |
  'x' | 'y' | 'z' | 'vx' | 'vy' | 'vz' | 'yaw' | 'pitch' | 'height'>;

/** Decode directly into a ring. Membership is indexed by server seat rather
 * than list order, so a departure never interpolates two different agents. */
export class SnapshotBuffer {
  private readonly frames = Array.from({ length: HISTORY }, emptySnapshot);
  private readonly sampled: RemotePose[] = emptySnapshot().fighters;
  private count = 0;
  private received = 0;
  private offset = 0;
  private synced = false;
  latest: SnapshotMsg | null = null;
  delay = 2 * INTERVAL;
  ping = 0;
  jitter = 0;
  late = 0;

  reset(): void {
    this.latest = null;
    this.count = this.received = this.jitter = this.late = 0;
    this.offset = this.ping = 0;
    this.synced = false;
    this.delay = 2 * INTERVAL;
  }

  sync(sent: number, server: number, now: number): void {
    const latency = Math.max(0, now - sent);
    const offset = server - (sent + latency / 2);
    const fresh = !this.synced || Math.abs(offset - this.offset) > 200;
    this.ping = fresh ? latency : lerp(this.ping, latency, 0.25);
    this.offset = fresh ? offset : lerp(this.offset, offset, 0.15);
    this.synced = true;
  }

  age(now: number): number {
    if (!this.latest) return 0;
    return Math.max(0, this.synced ? now + this.offset - this.latest.t : now - this.received);
  }

  push(data: ArrayBuffer | Uint8Array | DataView, now: number): SnapshotMsg {
    const next = decodeSnapshot(data, this.frames[this.count % HISTORY]!);
    const prev = this.latest;
    if (prev && (prev.round !== next.round || prev.arena !== next.arena)) {
      // The new frame could be in any cell: retain the cursor, discard older history by epoch.
      this.jitter = this.late = 0;
    } else if (prev) {
      const gap = now - this.received;
      const expected = Math.max(1, (next.tick - prev.tick) * SNAPSHOT_HZ / SERVER_HZ);
      this.jitter = lerp(this.jitter, Math.abs(gap - (next.t - prev.t)), 0.1);
      // TCP hides packet loss. Track missed publications and late deliveries,
      // never label this as a measurement of physical packet loss.
      const late = Math.max(expected - 1, gap > INTERVAL * 1.55 ? 1 : 0);
      this.late = lerp(this.late, late / expected, 0.04);
      this.delay = clamp(2 * INTERVAL + this.jitter * 0.8, 40, 80);
    }
    this.count++;
    this.received = now;
    this.latest = next;
    return next;
  }

  sample(now: number): readonly RemotePose[] {
    const last = this.latest;
    if (!last) return this.sampled;
    const target = (this.synced ? now + this.offset - this.ping / 2 : last.t + now - this.received) - this.delay;
    let a = last, b = last;
    for (let i = 2; i <= HISTORY && i <= this.count && a.t > target; i++) {
      const older = this.frames[(this.count - i) % HISTORY]!;
      if (older.round !== last.round || older.arena !== last.arena) break;
      b = a;
      a = older;
    }
    const t = a === b ? 1 : clamp((target - a.t) / (b.t - a.t), 0, 1);
    const extra = clamp(target - last.t, 0, 50) / 1000;
    for (let i = 0; i < SEATS; i++) {
      const f = this.sampled[i]!, start = a.fighters[i]!, current = last.fighters[i]!;
      f.active = current.active;
      if (!current.active) continue;
      let end = b.fighters[i]!;
      if (!end.active || end.life !== current.life || end.connected !== current.connected) end = current;
      f.life = end.life; f.team = end.team; f.connected = end.connected; f.alive = end.alive;
      f.onGround = end.onGround; f.weapon = end.weapon; f.ads = end.ads; f.health = end.health;
      f.sliding = end.sliding; f.speedy = end.speedy; f.double = end.double;
      f.respawn = end.respawn; f.spawnProtect = end.spawnProtect;
      f.vx = end.vx; f.vy = end.vy; f.vz = end.vz;
      if (!end.alive || !start.active || start.life !== end.life || start.connected !== end.connected) {
        f.x = end.x; f.y = end.y; f.z = end.z;
        f.yaw = end.yaw; f.pitch = end.pitch; f.height = end.height;
        continue;
      }
      f.x = lerp(start.x, end.x, t) + end.vx * extra;
      f.y = lerp(start.y, end.y, t) + end.vy * extra;
      f.z = lerp(start.z, end.z, t) + end.vz * extra;
      f.yaw = start.yaw + angDelta(start.yaw, end.yaw) * t;
      f.pitch = lerp(start.pitch, end.pitch, t);
      f.height = lerp(start.height, end.height, t);
    }
    return this.sampled;
  }
}
