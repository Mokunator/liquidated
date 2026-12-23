import type { IncomingMessage, Server } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import {
  BIN_INPUT, BIN_PING, decodeInput, decodePingTime, encodePong, encodeSelf, MAX_SNAPSHOT_BYTES, SELF_BYTES,
} from '../../src/net/binary.ts';
import {
  emptyInput, PROTOCOL_VERSION, SERVER_HZ, SNAPSHOT_HZ,
  type ChatLine, type ClientMsg, type MatchReward, type RoomInfo, type SelfSnap, type ServerMsg,
} from '../../src/net/protocol.ts';
import { FREE_PRIMARIES } from '../../src/game/modes.ts';
import { SECONDARY_IDS, type WeaponId } from '../../src/game/types.ts';
import { ChatGuard } from './chat.ts';
import { RoomError, Rooms, type Guest, type Player, type Room, type Watcher } from './rooms.ts';
import type { RoundReport } from './sim.ts';

export interface ArenaOptions {
  region: string;
  allowed: (origin?: string, host?: string) => boolean;
  authenticate: (ticket: string) => Player | null;
  /** Bank a finished match and say what everybody got for it. */
  report: (report: RoundReport) => ReadonlyMap<string, MatchReward>;
  /** The address a request really came from, behind whatever proxy is in front. */
  address?: (req: IncomingMessage) => string;
  maxPeers?: number;
}

export interface Arena {
  stop(): void;
  preview(code: string): RoomInfo | null;
  online(): number;
  matches(): number;
  readonly rooms: Rooms;
}

const PERIOD = 1000 / SERVER_HZ;
const BROADCAST_EVERY = SERVER_HZ / SNAPSHOT_HZ;
const MAX_PENDING = 16 * MAX_SNAPSHOT_BYTES;
const PER_ADDRESS = 24;
const HISTORY = 30;

// ws may retain a view until the socket flushes. Never overwrite an in-flight
// frame, even when only one of the recipients is on a slow connection.
class Packet {
  readonly bytes = new Uint8Array(MAX_SNAPSHOT_BYTES);
  readonly view = new DataView(this.bytes.buffer);
  pending = false;
  readonly release = (): void => { this.pending = false; };
}

class Peer implements Guest, Watcher {
  readonly ws: WebSocket;
  readonly ip: string;
  player!: Player;
  known = false;
  lobby = false;
  spectator = false;
  room: Room | null = null;
  slot = -1;
  lastEvent = 0;
  pingAt = 0;
  rtt = 0;
  readonly opened = performance.now();
  lastPong = this.opened;
  private readonly packets = Array.from({ length: 4 }, () => new Packet());
  private budgetTime = this.opened;
  private tokens = 48;
  private controls = 12;

  constructor(ws: WebSocket, ip: string) { this.ws = ws; this.ip = ip; }

  get live(): boolean { return this.ws.readyState === WebSocket.OPEN; }

  allow(input: boolean, now: number): boolean {
    const elapsed = (now - this.budgetTime) / 1000;
    this.budgetTime = now;
    this.tokens = Math.min(48, this.tokens + elapsed * 160);
    this.controls = Math.min(12, this.controls + elapsed * 5);
    return input ? --this.tokens >= 0 : --this.controls >= 0;
  }

  send(msg: ServerMsg): void { if (this.live) this.ws.send(JSON.stringify(msg)); }

  refuse(message: string): void {
    this.send({ type: 'error', message });
    this.ws.close(1008);
  }

  frame(world: Uint8Array, self: SelfSnap | null, seconds: number): void {
    if (!this.live || this.ws.bufferedAmount >= MAX_PENDING) return;
    if (!self) {
      const packet = this.packets.find(p => !p.pending);
      if (!packet) return;
      packet.bytes.set(world);
      packet.pending = true;
      this.ws.send(packet.bytes.subarray(0, world.length), packet.release);
      return;
    }
    const packet = this.packets.find(p => !p.pending);
    if (!packet) return; // only superseded state can be skipped
    packet.bytes.set(world);
    encodeSelf(self, packet.view, world.length, seconds);
    packet.pending = true;
    this.ws.send(packet.bytes.subarray(0, world.length + SELF_BYTES), packet.release);
  }

  event(bytes: Uint8Array): void {
    if (!this.live) return;
    if (this.ws.bufferedAmount > MAX_PENDING * 4) this.ws.terminate();
    else this.ws.send(bytes);
  }
}

export function attachArena(server: Server, options: ArenaOptions): Arena {
  const wss = new WebSocketServer({ noServer: true, perMessageDeflate: false, maxPayload: 4096, clientTracking: false });
  const peers = new Set<Peer>();
  const addresses = new Map<string, number>();
  const seated = new Map<string, Peer>();
  const guard = new ChatGuard();
  const history: ChatLine[] = [];
  const input = emptyInput();
  const maxPeers = options.maxPeers ?? 300;
  // The ledger write waits for the end of the tick, so it never delays a frame.
  const rooms = new Rooms((room, report) => setImmediate(() => {
    try { room.reward(options.report(report)); }
    catch (err) { console.error('Could not bank a match', err); }
  }), Math.max(4, Math.ceil(maxPeers / 4)));

  function detach(peer: Peer, deliberate: boolean): void {
    const { room, slot } = peer;
    peer.room = null;
    peer.slot = -1;
    if (!room) return;
    if (peer.spectator) { room.unwatch(peer); return; }
    if (seated.get(peer.player.wallet) === peer) seated.delete(peer.player.wallet);
    room.part(slot, deliberate, performance.now());
  }

  function aim(peer: Peer): void {
    const next = rooms.pickWatch();
    if (peer.room === next) return;
    if (peer.room) peer.room.unwatch(peer);
    peer.room = next;
    next.watch(peer);
  }

  function forget(peer: Peer, deliberate: boolean): void {
    if (!peers.delete(peer)) return;
    const n = (addresses.get(peer.ip) ?? 1) - 1;
    if (n > 0) addresses.set(peer.ip, n); else addresses.delete(peer.ip);
    detach(peer, deliberate);
  }

  function identify(peer: Peer, ticket: unknown): boolean {
    const player = typeof ticket === 'string' ? options.authenticate(ticket) : null;
    if (!player) return false;
    peer.player = player;
    return peer.known = true;
  }

  function say(peer: Peer, line: ChatLine): void {
    if (line.channel === 'lobby') {
      history.push(line);
      if (history.length > HISTORY) history.shift();
      for (const other of peers) if (other.lobby) other.send({ type: 'chat', ...line });
      return;
    }
    const { room } = peer, team = room?.sim.bodies[peer.slot]?.team;
    if (!room || !team) return;
    room.tell({ type: 'chat', ...line, team }, line.channel === 'team' && room.sim.mode.teams
      ? slot => room.sim.bodies[slot]?.team === team : undefined);
  }

  function control(peer: Peer, msg: ClientMsg, now: number): void {
    switch (msg.type) {
      case 'leave':
        forget(peer, true);
        peer.ws.close(1000);
        return;
      case 'watch':
        if (peer.room || peer.spectator || msg.version !== PROTOCOL_VERSION) return peer.refuse('There is a new version. Refresh to play.');
        peer.known = true;
        peer.spectator = true;
        peer.lobby = false;
        aim(peer);
        peer.pingAt = now;
        peer.ws.ping();
        return;
      case 'lobby':
        if (msg.version !== PROTOCOL_VERSION) return peer.refuse('There is a new version. Refresh to play.');
        if (msg.ticket) identify(peer, msg.ticket);
        peer.lobby = true;
        for (const line of history) peer.send({ type: 'chat', ...line });
        peer.send({ type: 'lobby', online: peers.size, rooms: rooms.list() });
        return;
      case 'join': {
        // No client position, damage or result is ever accepted, only a request to play.
        if (peer.room || peer.spectator || msg.version !== PROTOCOL_VERSION) return peer.refuse('There is a new version. Refresh to play.');
        if (!identify(peer, msg.ticket)) return peer.refuse('Session expired. Sign in again.');
        const { wallet } = peer.player, target = msg.target ?? { quick: 'any' };
        const ranked = 'quick' in target && target.quick === 'ranked';
        if (ranked && wallet.startsWith('guest_')) return peer.refuse('Connect a wallet to play Ranked.');
        const other = seated.get(wallet);
        if (other) {
          // The same player from a second tab, or a connection that died without saying so.
          detach(other, msg.resume !== true);
          peers.delete(other);
          other.refuse('You joined from somewhere else.');
        }
        peer.lastEvent = Number.isSafeInteger(msg.lastEvent) ? msg.lastEvent! : 0;
        peer.lobby = false;
        try {
          const room = rooms.place(target, peer);
          const slot = room.admit(peer, primary(msg.primary), secondary(msg.secondary), now);
          if (slot < 0) return peer.refuse('That match just filled up. Try again.');
          peer.room = room;
          peer.slot = slot;
          seated.set(wallet, peer);
        } catch (err) {
          if (!(err instanceof RoomError)) throw err;
          return peer.refuse(err.message);
        }
        peer.pingAt = now;
        peer.ws.ping();
        return;
      }
      case 'loadout':
        if (!peer.spectator) peer.room?.sim.setLoadout(peer.slot, primary(msg.primary), secondary(msg.secondary));
        return;
      case 'chat': {
        if (!peer.known || peer.spectator || !['lobby', 'match', 'team'].includes(msg.channel)) return;
        if (msg.channel === 'lobby' ? !peer.lobby : !peer.room) return;
        const verdict = guard.check(peer.player.wallet, peer.ip, String(msg.text ?? ''), now);
        if (!verdict) return;
        if ('notice' in verdict) peer.send({ type: 'notice', message: verdict.notice });
        else say(peer, { from: peer.player.callsign, text: verdict.text, channel: msg.channel });
        return;
      }
      default: peer.refuse('Unknown command.');
    }
  }

  wss.on('connection', (ws: WebSocket, _req: IncomingMessage, ip: string) => {
    const peer = new Peer(ws, ip);
    peers.add(peer);
    addresses.set(ip, (addresses.get(ip) ?? 0) + 1);
    peer.send({ type: 'welcome', version: PROTOCOL_VERSION, region: options.region });
    ws.on('error', () => ws.terminate());
    ws.on('close', () => forget(peer, false));
    ws.on('pong', () => {
      if (!peer.pingAt) return;
      peer.lastPong = performance.now();
      const sample = peer.lastPong - peer.pingAt;
      peer.rtt = peer.rtt ? peer.rtt * 0.8 + sample * 0.2 : sample;
      peer.pingAt = 0;
      peer.room?.sim.setRtt(peer.slot, peer.rtt);
    });
    ws.on('message', (raw, binary) => {
      if (!peers.has(peer) || !peer.live) return;
      const now = performance.now();
      if (!Buffer.isBuffer(raw)) return peer.refuse('Invalid message.');
      const isInput = binary && raw[0] === BIN_INPUT;
      if (!peer.allow(isInput, now)) return peer.refuse('Message rate exceeded.');
      try {
        if (!binary) control(peer, JSON.parse(raw.toString('utf8')) as ClientMsg, now);
        else if (isInput) { if (!peer.spectator) peer.room?.sim.setInput(peer.slot, decodeInput(raw, input)); }
        else if (raw[0] === BIN_PING) ws.send(encodePong(decodePingTime(raw), now));
        else peer.refuse('Invalid arena command.');
      } catch {
        peer.refuse('Invalid arena packet.');
      }
    });
  });

  server.on('upgrade', (req, socket, head) => {
    const ip = options.address?.(req) ?? req.socket.remoteAddress ?? '';
    if (req.url !== '/arena' && req.url !== '/' || !options.allowed(req.headers.origin, req.headers.host)
      || peers.size >= maxPeers || (addresses.get(ip) ?? 0) >= PER_ADDRESS) {
      socket.destroy();
      return;
    }
    req.socket.setNoDelay(true);
    wss.handleUpgrade(req, socket, head, ws => wss.emit('connection', ws, req, ip));
  });

  let next = performance.now(), ticks = 0;
  const timer = setInterval(() => {
    const now = performance.now();
    if (now < next) return;
    next = Math.max(next, now - 4 * PERIOD);
    do {
      rooms.tick(next, ++ticks % BROADCAST_EVERY === 0);
      next += PERIOD;
    } while (next <= now);
  }, 4);

  let feed = '';
  const cameras = setInterval(() => {
    for (const peer of peers) if (peer.spectator) aim(peer);
  }, 1500);

  const lobby = setInterval(() => {
    const msg: ServerMsg = { type: 'lobby', online: peers.size, rooms: rooms.list() };
    // Clocks alone aren't news. Clients count those down themselves.
    const summary = JSON.stringify([msg.online, msg.rooms.map(({ left, ...rest }) => [rest, left > 0])]);
    if (summary === feed) return;
    feed = summary;
    for (const peer of peers) if (peer.lobby) peer.send(msg);
  }, 1500);

  const heartbeat = setInterval(() => {
    const now = performance.now();
    for (const peer of peers) {
      if (!peer.live) continue;
      if (now - peer.lastPong > (peer.lobby ? 30_000 : 6000) || !peer.known && !peer.lobby && now - peer.opened > 5000) peer.ws.terminate();
      else if (!peer.pingAt) { peer.pingAt = now; peer.ws.ping(); }
    }
  }, 1000);

  return {
    stop() {
      for (const t of [timer, cameras, lobby, heartbeat]) clearInterval(t);
      rooms.close();
      for (const peer of [...peers]) peer.ws.close(1012);
      wss.close();
    },
    preview: code => rooms.find(code)?.info() ?? null,
    online: () => peers.size,
    matches: () => rooms.size,
    rooms,
  };
}

const primary = (id: unknown): WeaponId => FREE_PRIMARIES.find(gun => gun === id) ?? 'rifle';
const secondary = (id: unknown): WeaponId => SECONDARY_IDS.find(gun => gun === id) ?? 'pistol';
