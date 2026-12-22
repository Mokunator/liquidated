import assert from 'node:assert/strict';
import { once } from 'node:events';
import { setTimeout as wait } from 'node:timers/promises';
import { BIN_EVENT, BIN_SNAPSHOT, decodeEvent, decodeSnapshot, encodeInput, INPUT_BYTES } from '../src/net/binary.ts';
import { DEFAULT_COSMETICS, emptyInput, emptySnapshot, PROTOCOL_VERSION, type ServerMsg } from '../src/net/protocol.ts';

export async function until(test: () => boolean, description: string, timeout = 6000): Promise<void> {
  const end = performance.now() + timeout;
  while (!test()) {
    if (performance.now() >= end) throw new Error(`Timed out: ${description}`);
    await wait(15);
  }
}

export async function post(port: number, path: string, payload: object, expected = 200) {
  const response = await fetch(`http://127.0.0.1:${port}/${path}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
  });
  assert.equal(response.status, expected, path);
  return response.json();
}

/** Only talks to loopback. Uses the public guest, ticket and WebSocket APIs. */
export class TestAgent {
  readonly state = emptySnapshot();
  readonly cmd = emptyInput();
  readonly writer = new DataView(new ArrayBuffer(INPUT_BYTES));
  readonly name: string;
  readonly api: number;
  slot = -1;
  token = '';
  waiting = 0;
  snapshots = 0;
  kills = 0;
  lastEvent = 0;
  resumed = false;
  error = '';
  socket?: WebSocket;
  roster: string[] = [];

  constructor(api: number, name: string) {
    this.api = api;
    this.name = name;
  }

  get me() { return this.state.fighters[this.slot]; }

  async join(port: number, region: string): Promise<void> {
    if (!this.token) {
      const { token } = await post(this.api, 'auth/guest', {});
      this.token = token;
      await post(this.api, 'profile', { token, callsign: this.name, ...DEFAULT_COSMETICS });
    }
    const { ticket } = await post(this.api, 'arena/ticket', { token: this.token, region });
    const ws = this.socket = new WebSocket(`ws://127.0.0.1:${port}/arena`);
    ws.binaryType = 'arraybuffer';
    const before = this.snapshots;
    this.waiting = 0;
    ws.onmessage = ({ data }) => {
      if (this.socket !== ws) return;
      if (typeof data === 'string') {
        const msg = JSON.parse(data) as ServerMsg;
        switch (msg.type) {
          case 'welcome':
            assert.equal(msg.region, region);
            ws.send(JSON.stringify({
              type: 'join', version: PROTOCOL_VERSION, ticket, primary: 'rail', secondary: 'pistol',
              lastEvent: this.lastEvent, resume: this.slot >= 0,
            }));
            break;
          case 'joined':
            this.waiting = 0;
            this.slot = msg.slot;
            this.resumed = msg.resumed;
            break;
          case 'waiting': this.waiting = msg.position; break;
          case 'roster': this.roster = msg.players.map(p => p.name); break;
          case 'error': this.error = msg.message; break;
        }
      } else {
        const kind = new Uint8Array(data)[0];
        if (kind === BIN_SNAPSHOT) {
          decodeSnapshot(data, this.state);
          this.snapshots++;
        } else if (kind === BIN_EVENT) {
          const event = decodeEvent(data);
          assert.ok(event.id > this.lastEvent, 'duplicate combat event');
          this.lastEvent = event.id;
          if (event.killed) this.kills++;
        }
      }
    };
    await until(() => this.snapshots > before || !!this.waiting || !!this.error, `join ${this.name}`);
    assert.equal(this.error, '');
  }

  input(fire = false, strafe = 0, forward = 0): void {
    const me = this.me, cmd = this.cmd;
    if (this.waiting || !me?.alive || this.socket?.readyState !== WebSocket.OPEN) return;
    cmd.seq++;
    cmd.life = me.life;
    cmd.yaw = me.team === 'emerald' ? Math.PI : 0;
    cmd.fire = fire;
    cmd.mx = strafe;
    cmd.mz = forward;
    this.socket.send(encodeInput(cmd, this.writer));
  }

  async close(deliberate = true): Promise<void> {
    const ws = this.socket;
    this.socket = undefined;
    if (!ws || ws.readyState === WebSocket.CLOSED) return;
    if (deliberate && ws.readyState === WebSocket.OPEN) ws.send('{"type":"leave"}');
    ws.close();
    await once(ws, 'close');
  }
}
