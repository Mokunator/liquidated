import {
  decodeBinaryMessage,
  encodeInput,
  encodePing,
  isBinaryPayload,
} from './binary.ts';
import type { InputMsg, ServerMsg, SnapshotMsg } from './protocol.ts';
import { wsUrl } from './wallet.ts';

const PING_EVERY_MS = 2000;

export class NetClient {
  private ws: WebSocket | null = null;
  private pingTimer = 0;
  connected = false;
  pingMs = 0;
  onMessage: ((msg: ServerMsg) => void) | null = null;
  onStatus: ((connected: boolean) => void) | null = null;

  connect(): void {
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) return;
    const ws = new WebSocket(wsUrl());
    ws.binaryType = 'arraybuffer';
    this.ws = ws;
    ws.addEventListener('open', () => {
      this.connected = true;
      this.onStatus?.(true);
      this.startPing();
    });
    ws.addEventListener('close', () => {
      this.connected = false;
      this.stopPing();
      this.onStatus?.(false);
      window.setTimeout(() => this.connect(), 1200);
    });
    ws.addEventListener('message', (ev) => {
      try {
        if (typeof ev.data !== 'string' && isBinaryPayload(ev.data as ArrayBuffer)) {
          const decoded = decodeBinaryMessage(ev.data as ArrayBuffer);
          if (!decoded) return;
          if (decoded.kind === 'pong') {
            this.pingMs = Math.max(0, performance.now() - decoded.clientTime);
            return;
          }
          if (decoded.kind === 'snapshot') this.onMessage?.(decoded.snap);
          return;
        }
        this.onMessage?.(JSON.parse(String(ev.data)) as ServerMsg);
      } catch {
        /* ignore malformed frames */
      }
    });
  }

  send(msg: Record<string, unknown> | InputMsg): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    if ((msg as InputMsg).type === 'input') {
      this.ws.send(encodeInput(msg as InputMsg, this.pingMs));
      return;
    }
    this.ws.send(JSON.stringify(msg));
  }

  private startPing(): void {
    this.stopPing();
    this.sendPing();
    this.pingTimer = window.setInterval(() => this.sendPing(), PING_EVERY_MS);
  }

  private stopPing(): void {
    if (this.pingTimer) window.clearInterval(this.pingTimer);
    this.pingTimer = 0;
  }

  private sendPing(): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(encodePing(performance.now()));
  }
}

interface SnapFrame {
  recv: number;
  snap: SnapshotMsg;
}

export class SnapshotBuffer {
  private frames: SnapFrame[] = [];
  private sampled: SnapshotMsg | null = null;
  private sampledFighters: SnapshotMsg['fighters'] = [];
  private delayMs = 70;
  private lastRecv = 0;
  private jitter = 0;

  push(snap: SnapshotMsg): void {
    const now = performance.now();
    if (this.lastRecv > 0) {
      const gap = now - this.lastRecv;
      this.jitter = this.jitter * 0.85 + Math.abs(gap - 25) * 0.15;
      this.delayMs = Math.max(60, Math.min(80, 60 + this.jitter * 0.35));
    }
    this.lastRecv = now;
    this.frames.push({ recv: now, snap });
    if (this.frames.length > 24) this.frames.shift();
  }

  sample(delayMs = this.delayMs): SnapshotMsg | null {
    if (this.frames.length === 0) return null;
    const now = performance.now();
    const target = now - delayMs;
    let prev = this.frames[0]!;
    let next = this.frames[this.frames.length - 1]!;
    for (let i = 0; i < this.frames.length; i++) {
      const frame = this.frames[i]!;
      if (frame.recv <= target) prev = frame;
      if (frame.recv >= target) {
        next = frame;
        break;
      }
    }

    const latest = this.frames[this.frames.length - 1]!;
    if (target > latest.recv) {
      const extra = Math.min(0.05, (target - latest.recv) / 1000);
      return this.writeSample(latest.snap, latest.snap, 1, extra);
    }
    if (prev === next || next.recv === prev.recv) return next.snap;
    const t = Math.max(0, Math.min(1, (target - prev.recv) / (next.recv - prev.recv)));
    return this.writeSample(prev.snap, next.snap, t, 0);
  }

  private writeSample(aSnap: SnapshotMsg, bSnap: SnapshotMsg, t: number, extra: number): SnapshotMsg {
    if (!this.sampled) {
      this.sampled = {
        ...bSnap,
        fighters: this.sampledFighters,
        lobby: bSnap.lobby,
        events: bSnap.events,
      };
    }
    this.sampled.t = bSnap.t;
    this.sampled.phase = bSnap.phase;
    this.sampled.phaseTime = bSnap.phaseTime;
    this.sampled.scoreEmerald = bSnap.scoreEmerald;
    this.sampled.scoreCrimson = bSnap.scoreCrimson;
    this.sampled.round = bSnap.round;
    this.sampled.banner = bSnap.banner;
    this.sampled.online = bSnap.online;
    this.sampled.humans = bSnap.humans;
    this.sampled.queue = bSnap.queue;
    this.sampled.lobby = bSnap.lobby;
    this.sampled.events = bSnap.events;
    const count = bSnap.fighters.length;
    while (this.sampledFighters.length < count) {
      this.sampledFighters.push({ ...bSnap.fighters[this.sampledFighters.length]! });
    }
    this.sampledFighters.length = count;
    for (let i = 0; i < count; i++) {
      const b = bSnap.fighters[i]!;
      const a = aSnap.fighters[i] ?? b;
      const out = this.sampledFighters[i]!;
      out.id = b.id;
      out.kind = b.kind;
      out.name = b.name;
      out.team = b.team;
      out.x = a.x + (b.x - a.x) * t + b.vx * extra;
      out.y = a.y + (b.y - a.y) * t + b.vy * extra;
      out.z = a.z + (b.z - a.z) * t + b.vz * extra;
      out.yaw = lerpAngle(a.yaw, b.yaw, t);
      out.pitch = a.pitch + (b.pitch - a.pitch) * t;
      out.vx = b.vx;
      out.vy = b.vy;
      out.vz = b.vz;
      out.health = b.health;
      out.armor = b.armor;
      out.alive = b.alive;
      out.onGround = b.onGround;
      out.crouching = b.crouching;
      out.weapon = b.weapon;
      out.mag = b.mag;
      out.reserve = b.reserve;
      out.reload = b.reload;
      out.height = b.height;
      out.eye = b.eye;
      out.kills = b.kills;
      out.deaths = b.deaths;
      out.headshots = b.headshots;
      out.cash = b.cash;
      out.primary = b.primary;
      out.secondary = b.secondary;
      out.cosmetics = b.cosmetics;
    }
    this.sampled.fighters = this.sampledFighters;
    return this.sampled;
  }
}

function lerpAngle(a: number, b: number, t: number): number {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}
