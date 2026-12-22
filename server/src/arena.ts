import type { Server } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import {
  BIN_INPUT, BIN_PING, decodeInput, decodePingTime, encodeEvent, encodePong, encodeSnapshot,
  EVENT_BYTES, MAX_SNAPSHOT_BYTES,
} from '../../src/net/binary.ts';
import {
  emptyInput, PROTOCOL_VERSION, RECONNECT_MS, SEATS, SERVER_HZ, SNAPSHOT_HZ, type ServerMsg,
} from '../../src/net/protocol.ts';
import type { WeaponId } from '../../src/game/types.ts';
import { ArenaSim, type Identity, type RoundReport } from './sim.ts';

export interface ArenaOptions {
  region: string;
  allowed: (origin?: string, host?: string) => boolean;
  authenticate: (ticket: string) => Identity | null;
  report: (report: RoundReport) => void;
}

class Peer {
  readonly ws: WebSocket;
  identity: Identity | null = null;
  primary: WeaponId = 'rifle';
  secondary: WeaponId = 'pistol';
  slot = -1;
  lastEvent = 0;
  pingAt = 0;
  rtt = 0;
  readonly opened = performance.now();
  lastPong = this.opened;
  private budgetTime = this.opened;
  private tokens = 48;
  private controls = 10;

  constructor(socket: WebSocket) { this.ws = socket; }

  allow(input: boolean, now: number): boolean {
    const elapsed = (now - this.budgetTime) / 1000;
    this.budgetTime = now;
    this.tokens = Math.min(48, this.tokens + elapsed * 160);
    this.controls = Math.min(10, this.controls + elapsed * 5);
    if (input) return --this.tokens >= 0;
    return --this.controls >= 0;
  }

  send(msg: ServerMsg): void {
    if (this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg));
  }

  refuse(message: string): void {
    this.send({ type: 'error', message });
    this.ws.close(1008);
  }
}

// ws may retain a view until the socket flushes. Never overwrite an in-flight
// frame, even when only one of the eight recipients is on a slow connection.
class Packet {
  readonly view = new DataView(new ArrayBuffer(MAX_SNAPSHOT_BYTES));
  pending = 0;
  private release = (): void => { this.pending--; };

  send(ws: WebSocket, bytes: Uint8Array): void {
    this.pending++;
    ws.send(bytes, this.release);
  }
}

const PERIOD = 1000 / SERVER_HZ;
const BROADCAST_EVERY = SERVER_HZ / SNAPSHOT_HZ;
const MAX_PENDING = 16 * MAX_SNAPSHOT_BYTES;

export function attachArena(server: Server, options: ArenaOptions): () => void {
  const wss = new WebSocketServer({ noServer: true, perMessageDeflate: false, maxPayload: 4096, clientTracking: false });
  const room = new ArenaSim();
  const peers = new Set<Peer>();
  const seated = new Map<string, Peer>();
  const waiting: Peer[] = [];
  const input = emptyInput();
  const packets = Array.from({ length: 16 }, () => new Packet());
  const kills = Array.from({ length: 64 }, () => ({ id: 0, t: 0, bytes: new Uint8Array(EVENT_BYTES) }));
  let killCursor = 0, revision = -1;

  function getPacket(): Packet | undefined {
    for (const packet of packets) if (!packet.pending) return packet;
    return undefined;
  }

  room.onResult = options.report;
  room.onEvent = event => {
    const packet = getPacket() ?? new Packet();
    const bytes = encodeEvent(event, packet.view);
    if (event.killed) {
      const entry = kills[killCursor++ % kills.length]!;
      entry.id = event.id;
      entry.t = performance.now();
      entry.bytes.set(bytes);
    }
    for (const peer of seated.values()) {
      const ws = peer.ws;
      if (ws.readyState !== WebSocket.OPEN) continue;
      if (ws.bufferedAmount > MAX_PENDING * 4) { ws.terminate(); continue; }
      packet.send(ws, bytes);
    }
  };

  function broadcastRoster(): void {
    revision = room.revision;
    const players = room.roster();
    for (const peer of seated.values()) peer.send({ type: 'roster', players });
    for (let i = 0; i < waiting.length; i++) waiting[i]!.send({ type: 'waiting', position: i + 1 });
  }

  function seat(peer: Peer): boolean {
    const identity = peer.identity!;
    const resumed = room.slotOf(identity.wallet) !== -1;
    const slot = room.join(identity, peer.primary, peer.secondary);
    if (slot < 0) return false;
    peer.slot = slot;
    seated.set(identity.wallet, peer);
    room.setRtt(slot, peer.rtt);
    peer.send({ type: 'joined', slot, resumed });
    broadcastRoster();
    if (resumed) {
      const since = performance.now() - RECONNECT_MS;
      for (let i = Math.max(0, killCursor - kills.length); i < killCursor; i++) {
        const entry = kills[i % kills.length]!;
        if (entry.t >= since && entry.id > peer.lastEvent) peer.ws.send(entry.bytes.slice());
      }
    }
    return true;
  }

  function admitNext(): void {
    while (waiting.length && seated.size < SEATS) {
      const peer = waiting.shift()!;
      if (peer.ws.readyState !== WebSocket.OPEN) continue;
      if (!seat(peer)) { waiting.unshift(peer); break; }
    }
    if (room.revision !== revision) broadcastRoster();
  }

  function remove(peer: Peer, deliberate: boolean): void {
    if (!peers.delete(peer)) return;
    const i = waiting.indexOf(peer);
    if (i >= 0) {
      waiting.splice(i, 1);
      broadcastRoster();
    }
    if (peer.slot < 0) return;
    seated.delete(peer.identity!.wallet);
    if (deliberate) room.leave(peer.slot);
    else room.disconnect(peer.slot, performance.now());
    peer.slot = -1;
    admitNext();
  }

  wss.on('connection', ws => {
    const peer = new Peer(ws);
    peers.add(peer);
    peer.send({ type: 'welcome', version: PROTOCOL_VERSION, region: options.region, ...room.status() });
    ws.on('error', () => ws.terminate());
    ws.on('close', () => remove(peer, false));
    ws.on('pong', () => {
      if (!peer.pingAt) return;
      peer.lastPong = performance.now();
      const sample = peer.lastPong - peer.pingAt;
      peer.rtt = peer.rtt ? peer.rtt * 0.8 + sample * 0.2 : sample;
      peer.pingAt = 0;
      room.setRtt(peer.slot, peer.rtt);
    });
    ws.on('message', (raw, binary) => {
      if (!peers.has(peer) || ws.readyState !== WebSocket.OPEN) return;
      const now = performance.now();
      if (!Buffer.isBuffer(raw)) return peer.refuse('Invalid message.');
      const isInput = binary && raw[0] === BIN_INPUT;
      if (!peer.allow(isInput, now)) return peer.refuse('Message rate exceeded.');
      try {
        if (binary) {
          if (isInput && peer.slot >= 0) room.setInput(peer.slot, decodeInput(raw, input));
          else if (raw[0] === BIN_PING) ws.send(encodePong(decodePingTime(raw), now));
          else peer.refuse('Invalid arena command.');
          return;
        }
        const msg = JSON.parse(raw.toString('utf8'));
        if (msg.type === 'leave') {
          remove(peer, true);
          ws.close(1000);
          return;
        }
        // No client position, damage, results or chat commands in the public room.
        if (peer.identity || msg.type !== 'join' || msg.version !== PROTOCOL_VERSION || typeof msg.ticket !== 'string') {
          return peer.refuse('Incompatible client. Refresh to join.');
        }
        const identity = options.authenticate(msg.ticket);
        if (!identity) return peer.refuse('Session expired. Sign in again.');
        const duplicate = seated.get(identity.wallet);
        if (duplicate && msg.resume === true) {
          remove(duplicate, false);
          duplicate.ws.close(1000);
        } else if (duplicate || waiting.some(other => other.identity?.wallet === identity.wallet)) {
          return peer.refuse('This agent is already in the room.');
        }
        peer.identity = identity;
        peer.primary = msg.primary;
        peer.secondary = msg.secondary;
        peer.lastEvent = Number.isSafeInteger(msg.lastEvent) ? msg.lastEvent : 0;
        if (!seat(peer)) {
          if (waiting.length >= 32) return peer.refuse('Room and waiting list full. Try another region.');
          waiting.push(peer);
          peer.send({ type: 'waiting', position: waiting.length });
        }
        peer.pingAt = now;
        ws.ping();
      } catch {
        peer.refuse('Invalid arena packet.');
      }
    });
  });

  server.on('upgrade', (req, socket, head) => {
    if ((req.url !== '/arena' && req.url !== '/') || !options.allowed(req.headers.origin, req.headers.host) || peers.size >= 128) {
      socket.destroy();
      return;
    }
    req.socket.setNoDelay(true);
    wss.handleUpgrade(req, socket, head, ws => wss.emit('connection', ws, req));
  });

  let next = performance.now(), ticks = 0;
  const timer = setInterval(() => {
    const now = performance.now();
    if (now < next) return;
    next = Math.max(next, now - 4 * PERIOD);
    do {
      room.tick(next);
      next += PERIOD;
      if (revision !== room.revision) admitNext();
      if (++ticks % BROADCAST_EVERY || !seated.size) continue;
      const packet = getPacket();
      if (!packet) continue; // only superseded state can be skipped
      const bytes = encodeSnapshot(room.snapshot(), packet.view);
      for (const peer of seated.values()) {
        const ws = peer.ws;
        if (ws.readyState === WebSocket.OPEN && ws.bufferedAmount < MAX_PENDING) packet.send(ws, bytes);
      }
    } while (next <= now);
  }, 4);
  const heartbeat = setInterval(() => {
    const now = performance.now();
    for (const peer of peers) {
      if (peer.ws.readyState !== WebSocket.OPEN) continue;
      if (now - peer.lastPong > 6000 || !peer.identity && now - peer.opened > 5000) {
        peer.ws.terminate();
      } else if (!peer.pingAt) {
        peer.pingAt = now;
        peer.ws.ping();
      }
    }
  }, 1000);
  return () => {
    clearInterval(timer);
    clearInterval(heartbeat);
    for (const peer of peers) peer.ws.terminate();
    wss.close();
  };
}
