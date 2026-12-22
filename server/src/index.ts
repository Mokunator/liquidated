import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ArmorId, Cosmetics, HeadgearId, VisorId } from '../../src/net/protocol.ts';
import { mergeProgress } from '../../src/game/persistence/progression.ts';
import { createSession, issueNonce, verifyLogin, walletFromToken } from './auth.ts';
import { addStats, callsignTaken, createGuestWallet, getProfile, isGuestWallet, listLeaderboard, saveLeaderboard, saveProfile } from './db.ts';
import { attachArena } from './arena.ts';
import { Tickets } from './tickets.ts';

const PORT = Number(process.env.PORT ?? 8080);
const region = process.env.ARENA_REGION || 'local';
const tickets = new Tickets(process.env.ARENA_SECRET);
const DIST = join(fileURLToPath(new URL('.', import.meta.url)), '..', '..', 'dist');
const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.json': 'application/json',
  '.map': 'application/json',
  '.woff2': 'font/woff2',
};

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
      json(res, 200, { ok: true });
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
      const existingWallet = walletFromToken(String(body.token ?? ''));
      const wallet = existingWallet && isGuestWallet(existingWallet) ? existingWallet : createGuestWallet();
      const token = existingWallet && isGuestWallet(existingWallet) ? String(body.token) : createSession(wallet);
      json(res, 200, { token, wallet, profile: getProfile(wallet), guest: true });
      return;
    }
    if (req.method === 'POST' && url.pathname === '/arena/ticket') {
      const body = await readBody(req);
      const wallet = walletFromToken(String(body.token ?? ''));
      const profile = wallet && getProfile(wallet);
      if (!profile || body.region !== region) return json(res, 401, { error: 'Valid session and region required' });
      return json(res, 200, { ticket: tickets.issue(profile, region) });
    }
    if (req.method === 'GET' && url.pathname === '/profile') {
      const token = url.searchParams.get('token') ?? '';
      const wallet = walletFromToken(token);
      if (!wallet) {
        json(res, 401, { error: 'Login required' });
        return;
      }
      json(res, 200, { wallet, profile: getProfile(wallet) });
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
        stats: existing?.stats ?? { liquidations: 0, deaths: 0, headshots: 0, wins: 0, matches: 0, xp: 0, level: 1 },
      });
      json(res, 200, { profile });
      return;
    }
    if (req.method === 'GET' && url.pathname === '/leaderboard') {
      json(res, 200, { rows: listLeaderboard() });
      return;
    }
    if (req.method === 'POST' && url.pathname === '/leaderboard') {
      const body = await readBody(req);
      const wallet = walletFromToken(String(body.token ?? ''));
      if (!wallet) {
        json(res, 401, { error: 'Login required' });
        return;
      }
      const profile = getProfile(wallet);
      if (!profile) {
        json(res, 200, { rows: listLeaderboard() });
        return;
      }
      const score = Math.floor(Number(body.score ?? 0));
      const liquidations = Number(body.liquidations ?? 0);
      const headshots = Number(body.headshots ?? 0);
      if (![score, liquidations, headshots].every(n => Number.isSafeInteger(n) && n >= 0) || headshots > liquidations) {
        json(res, 400, { error: 'Invalid run totals' });
        return;
      }
      saveLeaderboard(profile.callsign, score);
      if (body.final || body.retired) {
        addStats(wallet, {
          liquidations, headshots,
          wins: body.win ? 1 : 0,
          matches: 1,
          deaths: body.win || !body.final ? 0 : 1,
        });
      }
      const live = getProfile(wallet);
      if (live) {
        mergeProgress(live.stats, Number(body.level ?? 1), Number(body.xp ?? 0));
        saveProfile(live);
      }
      json(res, 200, { rows: listLeaderboard() });
      return;
    }
    if (serveStatic(url.pathname, res)) return;
    json(res, 404, { error: 'Not found' });
  } catch (err) {
    json(res, 500, { error: err instanceof Error ? err.message : 'Server error' });
  }
});

function allowedOrigin(origin?: string, host?: string): boolean {
  if (!origin) return true;
  try {
    const url = new URL(origin);
    if (url.hostname === 'localhost' || url.hostname === '127.0.0.1' || url.hostname === '[::1]') return true;
    if (host && url.host === host) return true;
    return (process.env.ALLOWED_ORIGINS ?? '').split(',').map(value => value.trim()).includes(url.origin);
  } catch {
    return false;
  }
}

const stopArena = attachArena(server, {
  region,
  allowed: allowedOrigin,
  authenticate: ticket => tickets.redeem(ticket, region),
  report: report => setImmediate(() => {
    for (const stats of report.players) addStats(stats.wallet, { ...stats, matches: 1 });
  }),
});
server.once('close', stopArena);
server.listen(PORT, () => console.log(`LIQUIDATED ledger and ${region} arena listening on ${PORT}`));

function serveStatic(pathname: string, res: ServerResponse): boolean {
  if (!existsSync(DIST)) return false;
  const safe = normalize(pathname).replace(/^(\.\.[/\\])+/, '').replace(/^\/+/, '');
  const route = pathname === '/play' || pathname === '/play/' ? 'play.html' : safe || 'index.html';
  let file = join(DIST, route);
  if (!file.startsWith(DIST)) return false;
  if (!existsSync(file) || statSync(file).isDirectory()) {
    file = join(DIST, pathname.startsWith('/play') ? 'play.html' : 'index.html');
  }
  if (!existsSync(file)) return false;
  const type = MIME[extname(file)] ?? 'application/octet-stream';
  res.writeHead(200, { 'Content-Type': type });
  createReadStream(file).pipe(res);
  return true;
}
