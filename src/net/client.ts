import {
  BIN_EVENT, BIN_PONG, BIN_SNAPSHOT, decodeEvent, decodePingTime, decodeServerTime,
  encodeInput, encodePing, INPUT_BYTES,
} from './binary.ts';
import {
  emptyEvent, PROTOCOL_VERSION, RECONNECT_MS,
  type ChatChannel, type ChatLine, type ClientMsg, type CombatEvent, type InputMsg, type JoinTarget, type LobbyPlayer,
  type MatchReward, type RoomInfo, type ServerMsg, type SnapshotMsg,
} from './protocol.ts';
import { SnapshotBuffer } from './snapshots.ts';
import { apiBase, wsUrl } from './wallet.ts';
import type { WeaponId } from '../game/types.ts';

export interface Connection {
  token: string;
  target: JoinTarget;
  primary: WeaponId;
  secondary: WeaponId;
}

export interface ArenaListener {
  status(message: string): void;
  joined(slot: number, resumed: boolean, room: RoomInfo): void;
  roster(players: LobbyPlayer[]): void;
  snapshot(frame: SnapshotMsg): void;
  event(event: CombatEvent): void;
  chat(line: ChatLine): void;
  reward(reward: MatchReward): void;
  notice(message: string): void;
  failed(message: string): void;
}

/** One use only, for one connection. */
export async function requestTicket(token: string, region: string, signal: AbortSignal): Promise<string> {
  const res = await fetch(`${apiBase()}/arena/ticket`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token, region }), signal,
  });
  if (res.status === 401) throw new Expired('Session expired. Sign in again.');
  if (!res.ok) throw new Error('Ticket unavailable');
  return (await res.json()).ticket;
}
class Expired extends Error {}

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
  /** The room we hold a seat in. Reconnecting always goes back to it. */
  private code = '';
  private ready = false;

  constructor(listener: ArenaListener) { this.listener = listener; }

  connect(connection: Connection): void {
    this.leave();
    this.connection = connection;
    this.listener.status('Finding you a match…');
    this.open();
  }

  /** Counts from the next spawn. A reconnect asks for the same guns. */
  loadout(primary: WeaponId, secondary: WeaponId): void {
    if (this.connection) Object.assign(this.connection, { primary, secondary });
    this.control({ type: 'loadout', primary, secondary });
  }

  chat(channel: ChatChannel, text: string): void { this.control({ type: 'chat', channel, text }); }

  private control(msg: ClientMsg): void {
    if (this.ready && this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(msg));
  }

  private open(): void {
    const connection = this.connection;
    if (!connection) return;
    this.frames.reset();
    this.lastUpdate = performance.now();
    let ws: WebSocket;
    try { ws = this.socket = new WebSocket(`${wsUrl()}/arena`); }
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
          this.receive(JSON.parse(message.data) as ServerMsg, ws, connection);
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

  private receive(msg: ServerMsg, ws: WebSocket, connection: Connection): void {
    switch (msg.type) {
      case 'welcome':
        if (msg.version !== PROTOCOL_VERSION) return this.fail('There is a new version. Refresh to play.');
        void this.admit(ws, connection, msg.region);
        break;
      case 'joined':
        this.ready = true;
        this.code = msg.room.code;
        this.retryUntil = 0;
        if (!msg.resumed) this.lastEvent = 0;
        this.listener.joined(msg.slot, msg.resumed, msg.room);
        break;
      case 'roster': this.listener.roster(msg.players); break;
      case 'chat': this.listener.chat(msg); break;
      case 'reward': this.listener.reward(msg.reward); break;
      case 'notice': this.listener.notice(msg.message); break;
      case 'error': this.fail(msg.message); break;
    }
  }

  private async admit(ws: WebSocket, connection: Connection, region: string): Promise<void> {
    const abort = this.ticket = new AbortController();
    try {
      const ticket = await requestTicket(connection.token, region, abort.signal);
      if (ws !== this.socket || ws.readyState !== WebSocket.OPEN) return;
      const msg: ClientMsg = {
        type: 'join', version: PROTOCOL_VERSION, ticket, target: this.code ? { code: this.code } : connection.target,
        resume: !!this.code, lastEvent: this.lastEvent, primary: connection.primary, secondary: connection.secondary,
      };
      ws.send(JSON.stringify(msg));
    } catch (err) {
      if (ws !== this.socket || abort.signal.aborted) return;
      if (err instanceof Expired) this.fail(err.message);
      else this.reconnect();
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
    this.retryUntil ||= now + (this.code ? RECONNECT_MS : 4500);
    if (now >= this.retryUntil) return this.fail('Could not reach the server. Check your connection and try again.');
    this.listener.status(this.code ? 'Connection lost. Getting you back in…' : 'Connecting…');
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
    this.code = '';
    this.retryUntil = this.lastEvent = 0;
  }
}
