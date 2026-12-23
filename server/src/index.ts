import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BUNDLES, bundlePrice, itemOf, priceOf } from '../../src/game/cosmetics/catalog.ts';
import { attachArena } from './arena.ts';
import { createSession, issueNonce, verifyLogin, walletFromToken } from './auth.ts';
import {
  backUp, callsignTaken, closeLedger, createGuestWallet, createProfile, gauntletBoard, getProfile, grantItems, isGuestWallet,
  mergeGuest, ownsItem, rankedBoard, ratingOf, recordRound, rename, saveGauntlet, saveOutfit, weeklyBoard,
} from './db.ts';
import { charge } from './payments.ts';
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
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.map': 'application/json',
  '.woff2': 'font/woff2',
};

if (process.env.NODE_ENV === 'production' && !process.env.LIQUIDATED_DATA_DIR) {
  console.warn('LIQUIDATED_DATA_DIR is not set. On most hosts accounts will be lost at the next deploy.');
}

const PRIVATE = /^(::ffff:)?(10|127|192\.168|172\.(1[6-9]|2\d|3[01])|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7]))\.|^::1$|^f[cd]/i;
/** Behind a host's proxy every socket comes from inside its network. Only then
 * is the address it passes on worth believing. */
function address(req: IncomingMessage): string {
  const socket = req.socket.remoteAddress ?? '';
  const forwarded = PRIVATE.test(socket) ? String(req.headers['x-forwarded-for'] ?? '').split(',')[0]!.trim() : '';
  return forwarded || socket;
}

class HttpError extends Error {
  readonly status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}

function json(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

type Body = Record<string, unknown>;
async function readBody(req: IncomingMessage): Promise<Body> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > 16_384) throw new HttpError(413, 'Too much data');
    chunks.push(chunk as Buffer);
  }
  if (!size) return {};
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')) as Body; }
  catch { throw new HttpError(400, 'Invalid request'); }
}

// Guest accounts are free to make, so keep one address from filling the disk with them.
const recent = new Map<string, { n: number; until: number }>();
function limit(req: IncomingMessage, what: string, max: number, minutes: number): void {
  const now = Date.now(), key = `${what} ${address(req)}`;
  if (recent.size > 5000) for (const [k, entry] of recent) if (entry.until <= now) recent.delete(k);
  let entry = recent.get(key);
  if (!entry || entry.until <= now) recent.set(key, entry = { n: 0, until: now + minutes * 60_000 });
  if (++entry.n > max) throw new HttpError(429, 'Too many attempts. Try again in a few minutes.');
}

const validCallsign = (value: string): boolean => /^[A-Za-z0-9]{3,16}$/.test(value);
function signedIn(token: unknown): string {
  const wallet = walletFromToken(String(token ?? ''));
  if (!wallet) throw new HttpError(401, 'Login required');
  return wallet;
}

type Handler = (url: URL, body: Body, req: IncomingMessage) => unknown;
const routes: Record<string, Handler> = {
  'GET /health': () => ({ ok: true, players: arena.online(), matches: arena.matches() }),

  'GET /auth/nonce': url => {
    const wallet = url.searchParams.get('wallet') ?? '';
    if (wallet.length < 32 || wallet.length > 64) throw new HttpError(400, 'Invalid wallet');
    return { nonce: issueNonce(wallet) };
  },
  'POST /auth/verify': (_, body) => {
    const wallet = String(body.wallet ?? '');
    if (!verifyLogin(wallet, String(body.nonce ?? ''), String(body.signature ?? ''))) throw new HttpError(401, 'Signature rejected');
    // Both sides have proved who they are: the wallet by signature, the guest by its session.
    const guest = body.guestToken ? walletFromToken(String(body.guestToken)) : null;
    const merged = !!guest && mergeGuest(guest, wallet);
    return { token: createSession(wallet), profile: getProfile(wallet), merged };
  },
  'POST /auth/guest': (_, body, req) => {
    const existing = walletFromToken(String(body.token ?? ''));
    if (existing && isGuestWallet(existing)) return { token: String(body.token), wallet: existing, profile: getProfile(existing), guest: true };
    limit(req, 'guest', 40, 10);
    const wallet = createGuestWallet();
    return { token: createSession(wallet), wallet, profile: null, guest: true };
  },

  'POST /arena/ticket': (_, body) => {
    const wallet = signedIn(body.token), profile = getProfile(wallet);
    if (!profile || body.region !== region) throw new HttpError(401, 'Valid session and region required');
    const { callsign, outfit, stats } = profile;
    return { ticket: tickets.issue({ wallet, callsign, outfit, level: stats.level, rating: ratingOf(wallet) }, region) };
  },
  'GET /room': url => {
    const room = arena.preview(url.searchParams.get('code') ?? '');
    if (!room) throw new HttpError(404, 'That match has ended.');
    return { room };
  },

  'GET /profile': url => {
    const wallet = signedIn(url.searchParams.get('token'));
    return { wallet, profile: getProfile(wallet) };
  },
  'GET /profile/check': url => {
    const callsign = url.searchParams.get('callsign') ?? '';
    return { available: validCallsign(callsign) && !callsignTaken(callsign) };
  },
  'POST /profile': (_, body) => {
    const wallet = signedIn(body.token), callsign = String(body.callsign ?? '');
    if (!validCallsign(callsign)) throw new HttpError(400, 'Use 3–16 letters or numbers');
    if (callsignTaken(callsign, wallet)) throw new HttpError(409, 'Callsign taken');
    if (getProfile(wallet)) rename(wallet, callsign);
    else createProfile(wallet, callsign);
    if (body.outfit) saveOutfit(wallet, body.outfit);
    return { profile: getProfile(wallet) };
  },
  'POST /outfit': (_, body) => {
    const result = saveOutfit(signedIn(body.token), body.outfit);
    if ('missing' in result) throw new HttpError(403, `You don’t own ${itemOf(result.missing)!.name}`);
    return result;
  },

  'POST /shop/buy': async (_, body) => {
    const wallet = signedIn(body.token);
    const bundle = BUNDLES.find(b => b.id === body.bundle), item = itemOf(String(body.item ?? ''));
    const items = bundle ? bundle.items.filter(id => !ownsItem(wallet, id)) : item ? [item.id] : [];
    if (!bundle && item?.source !== 'shop') throw new HttpError(400, 'Not for sale');
    if (!items.length || item && ownsItem(wallet, item.id)) throw new HttpError(409, 'You already own this');
    const price = bundle && items.length === bundle.items.length ? bundlePrice(bundle) : items.reduce((sum, id) => sum + priceOf(itemOf(id)!), 0);
    if (await charge({ wallet, items, price }) === 'closed') throw new HttpError(503, 'Coming soon');
    grantItems(wallet, items, 'shop');
    return { profile: getProfile(wallet) };
  },

  'GET /leaderboard': url => {
    const board = url.searchParams.get('board');
    return { rows: board === 'ranked' ? rankedBoard() : board === 'gauntlet' ? gauntletBoard() : weeklyBoard() };
  },
  // The Gauntlet runs in the page. Its scores get a board, and nothing else.
  'POST /leaderboard': (_, body) => {
    const profile = getProfile(signedIn(body.token)), score = Math.floor(Number(body.score));
    if (!Number.isSafeInteger(score) || score < 0 || score > 1e8) throw new HttpError(400, 'Invalid score');
    if (profile) saveGauntlet(profile.callsign, score);
    return { rows: gauntletBoard() };
  },
};

const server = createServer(async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }
  try {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const route = routes[`${req.method} ${url.pathname}`];
    if (route) json(res, 200, await route(url, req.method === 'POST' ? await readBody(req) : {}, req));
    else if (req.method !== 'GET' || !serveStatic(url.pathname, res)) json(res, 404, { error: 'Not found' });
  } catch (err) {
    if (err instanceof HttpError) json(res, err.status, { error: err.message });
    else { console.error(err); json(res, 500, { error: 'Something went wrong. Try again.' }); }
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

const arena = attachArena(server, {
  region, address, allowed: allowedOrigin,
  authenticate: ticket => tickets.redeem(ticket, region),
  report: report => recordRound(region, report),
  maxPeers: Number(process.env.MAX_PLAYERS) || undefined,
});
server.listen(PORT, () => console.log(`LIQUIDATED ledger and ${region} arena listening on ${PORT}`));

const copy = (): void => void backUp().catch(err => console.error('Could not copy the accounts', err));
copy();
setInterval(copy, 86_400_000).unref();

// Hosts send SIGTERM before every deploy. Bank the matches in progress first.
let stopping = false;
function shutdown(): void {
  if (stopping) return;
  stopping = true;
  arena.stop();
  server.close();
  // Reports are written at the end of the tick they arrive in.
  setTimeout(() => { closeLedger(); process.exit(0); }, 150);
}
process.once('SIGTERM', shutdown);
process.once('SIGINT', shutdown);

function serveStatic(pathname: string, res: ServerResponse): boolean {
  if (!existsSync(DIST)) return false;
  const safe = normalize(pathname).replace(/^(\.\.[/\\])+/, '').replace(/^\/+/, '');
  const route = pathname === '/play' || pathname === '/play/' ? 'play.html'
    : pathname === '/live' || pathname === '/live/' ? 'live.html' : safe || 'index.html';
  let file = join(DIST, route);
  if (!file.startsWith(DIST)) return false;
  if (!existsSync(file) || statSync(file).isDirectory()) {
    file = join(DIST, pathname.startsWith('/play') ? 'play.html' : pathname.startsWith('/live') ? 'live.html' : 'index.html');
  }
  if (!existsSync(file)) return false;
  // Built assets are named after their contents, so they never change.
  res.writeHead(200, {
    'Content-Type': MIME[extname(file)] ?? 'application/octet-stream',
    'Cache-Control': pathname.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
  });
  createReadStream(file).pipe(res);
  return true;
}
