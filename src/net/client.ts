import {
  BIN_EVENT, BIN_PONG, BIN_SNAPSHOT, decodeEvent, decodePingTime, decodeServerTime,
  encodeInput, encodePing, INPUT_BYTES,
} from './binary.ts';
import {
  emptyEvent, PROTOCOL_VERSION, RECONNECT_MS,
  type CombatEvent, type InputMsg, type LobbyPlayer, type ServerMsg, type SnapshotMsg,
} from './protocol.ts';
import { SnapshotBuffer } from './snapshots.ts';
import { apiBase } from './wallet.ts';
import type { WeaponId } from '../game/types.ts';

export interface Connection {
  url: string;
  region: string;
  token: string;
  primary: WeaponId;
  secondary: WeaponId;
}

export interface ArenaListener {
  status(message: string, waiting: boolean): void;
  joined(slot: number, resumed: boolean): void;
  roster(players: LobbyPlayer[]): void;
  snapshot(frame: SnapshotMsg): void;
  event(event: CombatEvent): void;
  failed(message: string): void;
}

/** A client owns exactly one connection. An explicit leave cancels ticket
 * requests, backoff and heartbeat before a later join can create a new one. */
export class NetClient {
  readonly frames = new SnapshotBuffer();
  private readonly writer = new DataView(new ArrayBuffer(INPUT_BYTES));
  private readonly event = emptyEvent();
  private readonly listener: ArenaListener;
  private socket?: WebSocket;
  private connection?: Connection;
  private ticket?: AbortController;
  private heartbeat = 0;
  private retry = 0;
  private retryUntil = 0;
  private lastUpdate = 0;
  private lastEvent = 0;
  private seated = false;
  private ready = false;

  constructor(listener: ArenaListener) { this.listener = listener; }

  connect(connection: Connection): void {
    this.leave();
    this.connection = connection;
    this.listener.status('Joining Team Deathmatch…', false);
    this.open();
  }

  private open(): void {
    const connection = this.connection;
    if (!connection) return;
    this.frames.reset();
    this.lastUpdate = performance.now();
    let ws: WebSocket;
    try { ws = this.socket = new WebSocket(connection.url); }
    catch { this.fail('Invalid match server address.'); return; }
    ws.binaryType = 'arraybuffer';
    ws.onopen = () => this.ping();
    ws.onclose = e => {
      if (this.socket !== ws) return;
      if (e.code === 1000 || e.code === 1008) this.fail('Disconnected from the room.');
      else this.reconnect();
    };
    ws.onmessage = message => {
      if (this.socket !== ws) return;
      const now = performance.now();
      this.lastUpdate = now;
      try {
        if (typeof message.data === 'string') {
          this.control(JSON.parse(message.data) as ServerMsg, ws, connection);
          return;
        }
        const data = new DataView(message.data as ArrayBuffer);
        const kind = data.getUint8(0);
        if (kind === BIN_PONG) this.frames.sync(decodePingTime(data), decodeServerTime(data), now);
        else if (kind === BIN_SNAPSHOT && this.ready) this.listener.snapshot(this.frames.push(data, now));
        else if (kind === BIN_EVENT && this.ready) {
          const event = decodeEvent(data, this.event);
          if (event.id <= this.lastEvent) return;
          this.lastEvent = event.id;
          this.listener.event(event);
        }
      } catch (err) {
        console.error('Arena frame error', err);
        this.fail('Could not read the match. Refresh to try again.');
      }
    };
    this.heartbeat = window.setInterval(this.ping, 1000);
  }

  private ping = (): void => {
    const ws = this.socket, now = performance.now();
    if (now - this.lastUpdate > 4000 || (this.retryUntil && now >= this.retryUntil)) {
      this.reconnect();
      return;
    }
    if (ws?.readyState === WebSocket.OPEN) ws.send(encodePing(now));
  };

  private control(msg: ServerMsg, ws: WebSocket, connection: Connection): void {
    switch (msg.type) {
      case 'welcome':
        if (msg.version !== PROTOCOL_VERSION || connection.region && connection.region !== msg.region) {
          return this.fail('This arena and client do not match. Refresh to try again.');
        }
        void this.admit(ws, connection, msg.region);
        break;
      case 'waiting':
        this.retryUntil = 0;
        this.listener.status(`Room full · Waiting for a seat (position ${msg.position})`, true);
        break;
      case 'joined':
        this.ready = this.seated = true;
        this.retryUntil = 0;
        if (!msg.resumed) this.lastEvent = 0;
        this.listener.joined(msg.slot, msg.resumed);
        break;
      case 'roster': this.listener.roster(msg.players); break;
      case 'error': this.fail(msg.message); break;
    }
  }

  private async admit(ws: WebSocket, connection: Connection, region: string): Promise<void> {
    const abort = this.ticket = new AbortController();
    try {
      const res = await fetch(`${apiBase()}/arena/ticket`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: connection.token, region }), signal: abort.signal,
      });
      if (ws !== this.socket) return;
      if (res.status === 401) return this.fail('Session expired. Sign in again.');
      if (!res.ok) throw new Error('Ticket unavailable');
      const { ticket } = await res.json();
      if (ws !== this.socket || ws.readyState !== WebSocket.OPEN) return;
      ws.send(JSON.stringify({
        type: 'join', version: PROTOCOL_VERSION, ticket, resume: this.seated, lastEvent: this.lastEvent,
        primary: connection.primary, secondary: connection.secondary,
      }));
    } catch {
      if (ws === this.socket && !abort.signal.aborted) this.reconnect();
    }
  }

  input(cmd: InputMsg): void {
    const ws = this.socket;
    if (!this.ready || ws?.readyState !== WebSocket.OPEN || ws.bufferedAmount > 4096) return;
    ws.send(encodeInput(cmd, this.writer));
  }

  private reconnect(): void {
    this.close(false);
    const now = performance.now();
    this.retryUntil ||= now + (this.seated ? RECONNECT_MS : 4500);
    if (now >= this.retryUntil) return this.fail('Room unavailable. Check your connection and try again.');
    this.listener.status(this.seated ? 'Reconnecting to your seat…' : 'Connecting to the room…', false);
    this.retry = window.setTimeout(() => this.open(), 350);
  }

  private fail(message: string): void {
    this.leave();
    this.listener.failed(message);
  }

  private close(deliberate: boolean): void {
    window.clearInterval(this.heartbeat);
    window.clearTimeout(this.retry);
    this.ticket?.abort();
    this.ticket = undefined;
    const ws = this.socket;
    this.socket = undefined;
    this.ready = false;
    if (!ws) return;
    ws.onopen = ws.onmessage = ws.onclose = null;
    if (deliberate && ws.readyState === WebSocket.OPEN) ws.send('{"type":"leave"}');
    ws.close();
  }

  leave(): void {
    this.close(true);
    this.frames.reset();
    this.connection = undefined;
    this.seated = false;
    this.retryUntil = this.lastEvent = 0;
  }
}
