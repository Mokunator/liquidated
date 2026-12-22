import { randomBytes } from 'node:crypto';
import bs58 from 'bs58';
import nacl from 'tweetnacl';
import { authMessage } from '../../src/net/protocol.ts';

const nonces = new Map<string, { nonce: string; exp: number }>();
const sessions = new Map<string, { wallet: string; exp: number }>();

export function issueNonce(wallet: string): string {
  const nonce = randomBytes(16).toString('hex');
  nonces.set(wallet, { nonce, exp: Date.now() + 5 * 60_000 });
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
  sessions.set(token, { wallet, exp: Date.now() + 7 * 24 * 60 * 60_000 });
  return token;
}

export function walletFromToken(token: string | undefined): string | null {
  if (!token) return null;
  const session = sessions.get(token);
  if (!session || session.exp < Date.now()) return null;
  return session.wallet;
}
