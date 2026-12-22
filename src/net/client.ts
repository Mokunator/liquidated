import type { InputMsg, ServerMsg, SnapshotMsg } from './protocol.ts';
import { wsUrl } from './wallet.ts';

export class NetClient {
  private ws: WebSocket | null = null;
  connected = false;
  onMessage: ((msg: ServerMsg) => void) | null = null;
  onStatus: ((connected: boolean) => void) | null = null;

  connect(): void {
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) return;
    const ws = new WebSocket(wsUrl());
    this.ws = ws;
    ws.addEventListener('open', () => {
      this.connected = true;
      this.onStatus?.(true);
    });
    ws.addEventListener('close', () => {
      this.connected = false;
      this.onStatus?.(false);
      window.setTimeout(() => this.connect(), 1200);
    });
    ws.addEventListener('message', (ev) => {
      try {
        this.onMessage?.(JSON.parse(String(ev.data)) as ServerMsg);
      } catch {
        /* ignore malformed frames */
      }
    });
  }

  send(msg: Record<string, unknown> | InputMsg): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(JSON.stringify(msg));
  }
}

export class SnapshotBuffer {
  private frames: Array<{ recv: number; snap: SnapshotMsg }> = [];

  push(snap: SnapshotMsg): void {
    this.frames.push({ recv: performance.now(), snap });
    if (this.frames.length > 24) this.frames.shift();
  }

  sample(delayMs = 100): SnapshotMsg | null {
    if (this.frames.length === 0) return null;
    const target = performance.now() - delayMs;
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
    if (prev === next || next.recv === prev.recv) return next.snap;
    const t = Math.max(0, Math.min(1, (target - prev.recv) / (next.recv - prev.recv)));
    return {
      ...next.snap,
      fighters: next.snap.fighters.map((b, i) => {
        const a = prev.snap.fighters[i] ?? b;
        return {
          ...b,
          x: a.x + (b.x - a.x) * t,
          y: a.y + (b.y - a.y) * t,
          z: a.z + (b.z - a.z) * t,
          yaw: lerpAngle(a.yaw, b.yaw, t),
          pitch: a.pitch + (b.pitch - a.pitch) * t,
        };
      }),
    };
  }
}

function lerpAngle(a: number, b: number, t: number): number {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}
