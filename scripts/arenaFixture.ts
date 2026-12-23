import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import bs58 from 'bs58';
import nacl from 'tweetnacl';
import { BIN_EVENT, BIN_SNAPSHOT, decodeEvent, decodeSnapshot, encodeInput, INPUT_BYTES } from '../src/net/binary.ts';
import {
  authMessage, emptyInput, emptySnapshot, PROTOCOL_VERSION,
  type ChatLine, type JoinTarget, type LobbyPlayer, type MatchReward, type RoomInfo, type ServerMsg,
} from '../src/net/protocol.ts';

export async function until(test: () => boolean, description: string, timeout = 6000): Promise<void> {
  const end = performance.now() + timeout;
  while (!test()) {
    if (performance.now() >= end) throw new Error(`Timed out: ${description}`);
    await wait(15);
  }
}

/** The real server in its own process, on a throwaway ledger. */
export async function startServer(port: number, data = mkdtempSync(join(tmpdir(), 'liquidated-')), env: Record<string, string> = {}) {
  const child: ChildProcess = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', '--experimental-strip-types',
    fileURLToPath(new URL('../server/src/index.ts', import.meta.url))],
  { env: { ...process.env, PORT: String(port), LIQUIDATED_DATA_DIR: data, ...env }, stdio: ['ignore', 'pipe', 'inherit'] });
  await once(child.stdout!, 'data');
  return {
    data, child,
    async stop() { child.kill('SIGTERM'); await once(child, 'exit'); },
  };
}

export async function get(port: number, path: string, expected = 200) {
  const response = await fetch(`http://127.0.0.1:${port}/${path}`);
  assert.equal(response.status, expected, path);
  return response.json() as Promise<any>;
}

export async function post(port: number, path: string, payload: object, expected = 200) {
  const response = await fetch(`http://127.0.0.1:${port}/${path}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
  });
  const body = await response.json() as any;
  assert.equal(response.status, expected, `${path}: ${JSON.stringify(body)}`);
  return body;
}

/** Signs in the way Phantom does, with a key made up on the spot. */
export async function signIn(port: number, guestToken?: string, keys = nacl.sign.keyPair()) {
  const wallet = bs58.encode(keys.publicKey);
  const { nonce } = await get(port, `auth/nonce?wallet=${wallet}`);
  const signature = bs58.encode(nacl.sign.detached(new TextEncoder().encode(authMessage(wallet, nonce)), keys.secretKey));
  return { wallet, keys, ...await post(port, 'auth/verify', { wallet, nonce, signature, guestToken }) };
}

/** Only talks to loopback. Uses the public guest, ticket and WebSocket APIs. */
export class TestAgent {
  readonly state = emptySnapshot();
  readonly cmd = emptyInput();
  readonly writer = new DataView(new ArrayBuffer(INPUT_BYTES));
  readonly name: string;
  readonly port: number;
  slot = -1;
  token = '';
  snapshots = 0;
  bytes = 0;
  kills = 0;
  lastEvent = 0;
  resumed = false;
  error = '';
  notice = '';
  online = 0;
  room?: RoomInfo;
  rooms: RoomInfo[] = [];
  roster: LobbyPlayer[] = [];
  chat: ChatLine[] = [];
  rewards: MatchReward[] = [];
  socket?: WebSocket;
  /** Pretend to come from here. Only believed by a server behind a proxy. */
  from = '';

  constructor(port: number, name: string) { this.port = port; this.name = name; }

  get me() { return this.state.fighters[this.slot]; }

  async register(): Promise<void> {
    if (this.token) return;
    const guest = await fetch(`http://127.0.0.1:${this.port}/auth/guest`, {
      method: 'POST', body: '{}', headers: { 'Content-Type': 'application/json', ...this.from && { 'X-Forwarded-For': this.from } },
    });
    assert.equal(guest.status, 200, 'guest session');
    this.token = ((await guest.json()) as { token: string }).token;
    await post(this.port, 'profile', { token: this.token, callsign: this.name });
  }

  /** Resolves once the server has answered, whether or not it said yes. */
  async open(hello: (ticket: string) => object): Promise<void> {
    await this.register();
    const { ticket } = await post(this.port, 'arena/ticket', { token: this.token, region: 'local' });
    const headers = this.from ? { 'X-Forwarded-For': this.from } : {};
    const ws = this.socket = new WebSocket(`ws://127.0.0.1:${this.port}/arena`, { headers } as unknown as string[]);
    ws.binaryType = 'arraybuffer';
    this.error = '';
    let answered = false;
    ws.onclose = () => { answered = true; };
    ws.onmessage = ({ data }) => {
      if (this.socket !== ws) return;
      if (typeof data !== 'string') {
        this.bytes += data.byteLength;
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
        return;
      }
      const msg = JSON.parse(data) as ServerMsg;
      switch (msg.type) {
        case 'welcome': ws.send(JSON.stringify(hello(ticket))); return;
        case 'joined': this.slot = msg.slot; this.resumed = msg.resumed; this.room = msg.room; answered = true; return;
        case 'roster': this.roster = msg.players; return;
        case 'lobby': this.online = msg.online; this.rooms = msg.rooms; answered = true; return;
        case 'chat': this.chat.push(msg); return;
        case 'notice': this.notice = msg.message; return;
        case 'reward': this.rewards.push(msg.reward); return;
        case 'error': this.error = msg.message; answered = true; return;
      }
    };
    await until(() => answered, `answer for ${this.name}`);
  }

  async join(target: JoinTarget, resume = false): Promise<void> {
    if (!resume) this.lastEvent = 0;
    const before = this.snapshots;
    await this.open(ticket => ({
      type: 'join', version: PROTOCOL_VERSION, ticket, target, primary: 'rifle', secondary: 'deagle', lastEvent: this.lastEvent, resume,
    }));
    if (!this.error) await until(() => this.snapshots > before && this.roster.length > 0, `first frame for ${this.name}`);
  }

  lobby(): Promise<void> { return this.open(ticket => ({ type: 'lobby', version: PROTOCOL_VERSION, ticket })); }

  say(text: string, channel = 'match'): void { this.socket!.send(JSON.stringify({ type: 'chat', text, channel })); }

  input(keys: Partial<ReturnType<typeof emptyInput>> = {}): void {
    const self = this.state.self;
    if (!self?.alive || this.socket?.readyState !== WebSocket.OPEN) return;
    Object.assign(this.cmd, emptyInput(), { seq: Math.max(this.cmd.seq, self.ack) + 1, life: self.life }, keys);
    this.socket.send(encodeInput(this.cmd, this.writer));
  }

  async close(deliberate = true): Promise<void> {
    const ws = this.socket;
    this.socket = undefined;
    if (!ws || ws.readyState === WebSocket.CLOSED) return;
    if (deliberate && ws.readyState === WebSocket.OPEN) ws.send('{"type":"leave"}');
    const closed = once(ws, 'close');
    ws.close();
    await closed;
  }
}
