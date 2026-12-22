import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer, type RawData, type WebSocket } from 'ws';
import { decodeBinaryMessage, encodePong, encodeSnapshot, isBinaryPayload } from '../../src/net/binary.ts';
import type { ArmorId, Cosmetics, HeadgearId, InputMsg, VisorId } from '../../src/net/protocol.ts';
import { createSession, issueNonce, verifyLogin, walletFromToken } from './auth.ts';
import { callsignTaken, createGuestProfile, getProfile, saveProfile } from './db.ts';
import { ArenaSim } from './sim.ts';

const PORT = Number(process.env.PORT ?? 8080);
const DIST = join(fileURLToPath(new URL('.', import.meta.url)), '..', '..', 'dist');
const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.json': 'application/json',
  '.map': 'application/json',
  '.woff2': 'font/woff2',
};
const arena = new ArenaSim();

interface Client {
  ws: WebSocket;
  wallet: string | null;
  spectating: boolean;
  slot: number;
}

const clients = new Set<Client>();

function cors(res: ServerResponse): void {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
}

function json(res: ServerResponse, status: number, body: unknown): void {
  cors(res);
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
}

async function readBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  if (chunks.length === 0) return {};
  return JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>;
}

function validCallsign(value: string): boolean {
  return /^[A-Za-z0-9]{3,16}$/.test(value);
}

const VISORS: VisorId[] = ['emerald', 'cyan', 'gold', 'crimson', 'violet'];
const ARMORS: ArmorId[] = ['obsidian', 'carbon', 'desert', 'arctic'];
const HEADS: HeadgearId[] = ['helmet', 'hood', 'cyber'];

function parseCosmetics(body: Record<string, unknown>): Cosmetics | null {
  const visor = body.visor as VisorId;
  const armor = body.armor as ArmorId;
  const headgear = body.headgear as HeadgearId;
  if (!VISORS.includes(visor) || !ARMORS.includes(armor) || !HEADS.includes(headgear)) return null;
  return { visor, armor, headgear };
}

const server = createServer(async (req, res) => {
  cors(res);
  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }
  const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
  try {
    if (req.method === 'GET' && url.pathname === '/health') {
      json(res, 200, { ok: true, online: clients.size, humans: arena.humans() });
      return;
    }
    if (req.method === 'GET' && url.pathname === '/auth/nonce') {
      const wallet = url.searchParams.get('wallet') ?? '';
      if (wallet.length < 32) {
        json(res, 400, { error: 'Invalid wallet' });
        return;
      }
      json(res, 200, { nonce: issueNonce(wallet) });
      return;
    }
    if (req.method === 'POST' && url.pathname === '/auth/verify') {
      const body = await readBody(req);
      const wallet = String(body.wallet ?? '');
      const nonce = String(body.nonce ?? '');
      const signature = String(body.signature ?? '');
      if (!verifyLogin(wallet, nonce, signature)) {
        json(res, 401, { error: 'Signature rejected' });
        return;
      }
      const token = createSession(wallet);
      json(res, 200, { token, profile: getProfile(wallet) });
      return;
    }
    if (req.method === 'POST' && url.pathname === '/auth/guest') {
      const body = await readBody(req);
      const cosmetics = parseCosmetics({
        visor: body.visor ?? 'emerald',
        armor: body.armor ?? 'obsidian',
        headgear: body.headgear ?? 'helmet',
      }) ?? { visor: 'emerald' as const, armor: 'obsidian' as const, headgear: 'helmet' as const };
      const profile = createGuestProfile(cosmetics);
      const token = createSession(profile.wallet);
      json(res, 200, { token, profile, guest: true });
      return;
    }
    if (req.method === 'GET' && url.pathname === '/profile') {
      const token = url.searchParams.get('token') ?? '';
      const wallet = walletFromToken(token);
      if (!wallet) {
        json(res, 401, { error: 'Login required' });
        return;
      }
      json(res, 200, { profile: getProfile(wallet) });
      return;
    }
    if (req.method === 'GET' && url.pathname === '/profile/check') {
      const callsign = url.searchParams.get('callsign') ?? '';
      json(res, 200, { available: validCallsign(callsign) && !callsignTaken(callsign) });
      return;
    }
    if (req.method === 'POST' && url.pathname === '/profile') {
      const body = await readBody(req);
      const wallet = walletFromToken(String(body.token ?? ''));
      if (!wallet) {
        json(res, 401, { error: 'Login required' });
        return;
      }
      const callsign = String(body.callsign ?? '');
      const cosmetics = parseCosmetics(body);
      if (!validCallsign(callsign) || !cosmetics) {
        json(res, 400, { error: 'Invalid profile' });
        return;
      }
      if (callsignTaken(callsign, wallet)) {
        json(res, 409, { error: 'Callsign taken' });
        return;
      }
      const existing = getProfile(wallet);
      const profile = saveProfile({
        wallet,
        callsign,
        ...cosmetics,
        stats: existing?.stats ?? { liquidations: 0, deaths: 0, headshots: 0, wins: 0, matches: 0 },
      });
      json(res, 200, { profile });
      return;
    }
    if (serveStatic(url.pathname, res)) return;
    json(res, 404, { error: 'Not found' });
  } catch (err) {
    json(res, 500, { error: err instanceof Error ? err.message : 'Server error' });
  }
});

const wss = new WebSocketServer({ server });

function enableNoDelay(ws: WebSocket): void {
  const sock = (ws as unknown as { _socket?: { setNoDelay?: (v: boolean) => void } })._socket;
  sock?.setNoDelay?.(true);
}

function rawBytes(raw: RawData): Uint8Array | null {
  if (typeof raw === 'string') return null;
  if (raw instanceof ArrayBuffer) return new Uint8Array(raw);
  if (Array.isArray(raw)) return Buffer.concat(raw);
  return raw as Buffer;
}

wss.on('connection', (ws) => {
  enableNoDelay(ws);
  const client: Client = { ws, wallet: null, spectating: true, slot: -1 };
  clients.add(client);
  ws.send(JSON.stringify({ type: 'welcome', online: clients.size }));
  ws.on('message', (raw) => {
    try {
      const bytes = rawBytes(raw);
      if (bytes && isBinaryPayload(bytes)) {
        const decoded = decodeBinaryMessage(bytes);
        if (!decoded) return;
        if (decoded.kind === 'ping') {
          ws.send(encodePong(decoded.clientTime));
          return;
        }
        if (decoded.kind === 'input' && client.wallet) {
          arena.setInput(client.wallet, decoded.input);
        }
        return;
      }
      const msg = JSON.parse(String(raw)) as Record<string, unknown>;
      if (msg.type === 'spectate') {
        client.spectating = true;
        return;
      }
      if (msg.type === 'auth') {
        const wallet = walletFromToken(String(msg.token ?? ''));
        if (!wallet) {
          ws.send(JSON.stringify({ type: 'error', message: 'Login required' }));
          return;
        }
        client.wallet = wallet;
        return;
      }
      if (msg.type === 'join') {
        if (!client.wallet) {
          ws.send(JSON.stringify({ type: 'error', message: 'Login required' }));
          return;
        }
        const profile = getProfile(client.wallet);
        if (!profile) {
          ws.send(JSON.stringify({ type: 'error', message: 'Create a character first' }));
          return;
        }
        const primary = (msg.primary as InputMsg extends never ? never : string) || 'rifle';
        const secondary = String(msg.secondary ?? 'pistol');
        const picked = parseCosmetics(msg);
        const cosmetics = picked ?? { visor: profile.visor, armor: profile.armor, headgear: profile.headgear };
        if (picked) saveProfile({ ...profile, ...picked });
        const result = arena.join(
          client.wallet,
          profile.callsign,
          cosmetics,
          primary === 'smg' || primary === 'm4' || primary === 'rifle' ? primary : 'rifle',
          secondary === 'deagle' ? 'deagle' : 'pistol',
        );
        client.spectating = result.queued;
        client.slot = result.slot;
        ws.send(JSON.stringify({ type: 'joined', slot: result.slot, queued: result.queued }));
        return;
      }
      if (msg.type === 'leave') {
        if (client.wallet) arena.leave(client.wallet);
        client.spectating = true;
        return;
      }
      if (msg.type === 'input' && client.wallet) {
        arena.setInput(client.wallet, msg as unknown as InputMsg);
      }
      if (msg.type === 'buy' && client.wallet) {
        arena.buy(client.wallet, String(msg.weapon ?? ''));
      }
      if (msg.type === 'rematch' && client.wallet) {
        arena.rematch();
      }
      if (msg.type === 'chat' && client.wallet) {
        const profile = getProfile(client.wallet);
        const text = String(msg.text ?? '').replace(/\s+/g, ' ').trim().slice(0, 120);
        if (!profile || !text) return;
        const payload = JSON.stringify({
          type: 'chat',
          name: profile.callsign,
          team: arena.teamOf(client.wallet) ?? 'emerald',
          text,
          t: Date.now(),
        });
        for (const other of clients) {
          if (other.ws.readyState === 1) other.ws.send(payload);
        }
      }
    } catch {
      ws.send(JSON.stringify({ type: 'error', message: 'Bad message' }));
    }
  });
  ws.on('close', () => {
    if (client.wallet) arena.leave(client.wallet);
    clients.delete(client);
  });
});

setInterval(() => {
  arena.tick();
  const snap = arena.snapshot(clients.size);
  const payload = encodeSnapshot(snap);
  for (const client of clients) {
    if (client.ws.readyState !== 1) continue;
    if (client.wallet && !client.spectating) {
      const slot = arena.slotOf(client.wallet);
      if (slot >= 0 && slot !== client.slot) {
        client.slot = slot;
        client.ws.send(JSON.stringify({ type: 'joined', slot, queued: false }));
      }
    }
    client.ws.send(payload);
  }
}, 1000 / 40);

function serveStatic(pathname: string, res: ServerResponse): boolean {
  if (!existsSync(DIST)) return false;
  const safe = normalize(pathname).replace(/^(\.\.[/\\])+/, '').replace(/^\/+/, '');
  let file = join(DIST, safe || 'index.html');
  if (!file.startsWith(DIST)) return false;
  if (!existsSync(file) || statSync(file).isDirectory()) file = join(DIST, 'index.html');
  if (!existsSync(file)) return false;
  cors(res);
  res.writeHead(200, { 'Content-Type': MIME[extname(file)] ?? 'application/octet-stream' });
  createReadStream(file).pipe(res);
  return true;
}

server.listen(PORT, '0.0.0.0', () => {
  console.log(`LIQUIDATED server listening on ${PORT}`);
});
