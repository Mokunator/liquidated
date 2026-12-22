import { createHash, randomBytes } from 'node:crypto';
import bs58 from 'bs58';
import nacl from 'tweetnacl';
import { authMessage } from '../../src/net/protocol.ts';
import { sessionWallet, storeSession } from './db.ts';

const nonces = new Map<string, { nonce: string; exp: number }>();
let nextCleanup = 0;

export function issueNonce(wallet: string): string {
  const now = Date.now();
  if (now >= nextCleanup) {
    nextCleanup = now + 60_000;
    for (const [key, entry] of nonces) if (entry.exp <= now) nonces.delete(key);
  }
  const nonce = randomBytes(16).toString('hex');
  nonces.set(wallet, { nonce, exp: now + 5 * 60_000 });
  return nonce;
}

export function verifyLogin(wallet: string, nonce: string, signature: string): boolean {
  const entry = nonces.get(wallet);
  if (!entry || entry.nonce !== nonce || entry.exp < Date.now()) return false;
  try {
    const ok = nacl.sign.detached.verify(
      new TextEncoder().encode(authMessage(wallet, nonce)),
      bs58.decode(signature),
      bs58.decode(wallet),
    );
    if (ok) nonces.delete(wallet);
    return ok;
  } catch {
    return false;
  }
}

export function createSession(wallet: string): string {
  const token = randomBytes(24).toString('hex');
  storeSession(digest(token), wallet, Date.now() + 7 * 24 * 60 * 60_000);
  return token;
}

function digest(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function walletFromToken(token: string | undefined): string | null {
  if (!token || !/^[a-f0-9]{48}$/.test(token)) return null;
  return sessionWallet(digest(token));
}
