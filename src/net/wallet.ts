import bs58 from 'bs58';
import { authMessage } from './protocol.ts';

interface PhantomProvider {
  isPhantom?: boolean;
  publicKey: { toString(): string } | null;
  connect: () => Promise<{ publicKey: { toString(): string } }>;
  signMessage: (message: Uint8Array, display?: string) => Promise<{ signature: Uint8Array }>;
}

export interface SignedLogin {
  wallet: string;
  signature: string;
  nonce: string;
}

function phantom(): PhantomProvider | null {
  const w = window as unknown as { phantom?: { solana?: PhantomProvider }; solana?: PhantomProvider };
  return w.phantom?.solana ?? w.solana ?? null;
}

export function apiBase(): string {
  if (import.meta.env.VITE_API_URL) return import.meta.env.VITE_API_URL;
  if (!isLocalHost()) return `${location.protocol}//${location.host}`;
  return 'http://localhost:8080';
}

export function wsUrl(): string {
  if (import.meta.env.VITE_WS_URL) return import.meta.env.VITE_WS_URL;
  if (!isLocalHost()) return `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}`;
  return 'ws://localhost:8080';
}

export function isLocalHost(): boolean {
  return location.hostname === 'localhost' || location.hostname === '127.0.0.1';
}

export function openPhantomMobile(): void {
  const url = encodeURIComponent(location.href);
  location.href = `https://phantom.app/ul/browse/${url}?ref=${encodeURIComponent(location.origin)}`;
}

async function requestNonce(wallet: string): Promise<string> {
  const res = await fetch(`${apiBase()}/auth/nonce?wallet=${encodeURIComponent(wallet)}`);
  const data = (await res.json()) as { nonce?: string; error?: string };
  if (!res.ok || !data.nonce) throw new Error(data.error ?? 'Nonce failed');
  return data.nonce;
}

/** `guestToken` proves who this device was playing as, so that progress moves to the wallet. */
export async function verifyLogin(wallet: string, nonce: string, signature: string, guestToken?: string): Promise<{ token: string; profile: unknown; merged: boolean }> {
  const res = await fetch(`${apiBase()}/auth/verify`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ wallet, nonce, signature, guestToken }),
  });
  const data = (await res.json()) as { token?: string; profile?: unknown; merged?: boolean; error?: string };
  if (!res.ok || !data.token) throw new Error(data.error ?? 'Login failed');
  return { token: data.token, profile: data.profile ?? null, merged: !!data.merged };
}

export async function connectPhantom(): Promise<SignedLogin> {
  const provider = phantom();
  if (!provider) {
    if (/Android|iPhone|iPad/i.test(navigator.userAgent)) {
      openPhantomMobile();
      throw new Error('Opening Phantom…');
    }
    throw new Error('Phantom Wallet not found');
  }
  const connected = await provider.connect();
  const wallet = connected.publicKey.toString();
  const nonce = await requestNonce(wallet);
  const signed = await provider.signMessage(new TextEncoder().encode(authMessage(wallet, nonce)), 'utf8');
  return { wallet, nonce, signature: bs58.encode(signed.signature) };
}

export function truncateWallet(wallet: string): string {
  if (wallet.startsWith('guest_')) return 'GUEST';
  if (wallet.length < 10) return wallet;
  return `${wallet.slice(0, 4)}...${wallet.slice(-4)}`;
}

export interface StoredSession {
  token: string;
  wallet: string;
}

export function readStoredSession(): StoredSession | null {
  const token = localStorage.getItem('liquidated.token') || sessionStorage.getItem('liquidated.guestToken') || '';
  const wallet = localStorage.getItem('liquidated.wallet') || '';
  if (!token) return null;
  return { token, wallet };
}

export function writeStoredSession(token: string, wallet: string): void {
  localStorage.setItem('liquidated.token', token);
  localStorage.setItem('liquidated.wallet', wallet);
  sessionStorage.removeItem('liquidated.guestToken');
}

export function clearStoredSession(): void {
  localStorage.removeItem('liquidated.token');
  localStorage.removeItem('liquidated.wallet');
  sessionStorage.removeItem('liquidated.guestToken');
}

export async function fetchSessionProfile(token: string, signal?: AbortSignal): Promise<{ profile: unknown; wallet: string } | null> {
  const res = await fetch(`${apiBase()}/profile?token=${encodeURIComponent(token)}`, { signal });
  if (res.status === 401) return null;
  const data = (await res.json()) as { wallet?: string; profile?: { wallet?: string } | null };
  if (!res.ok) throw new Error('Could not restore session');
  return { profile: data.profile ?? null, wallet: data.wallet || data.profile?.wallet || '' };
}

export async function loginGuestSession(): Promise<{ token: string; wallet: string; profile: unknown }> {
  const existing = readStoredSession();
  const res = await fetch(`${apiBase()}/auth/guest`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(existing?.wallet.startsWith('guest_') ? { token: existing.token } : {}),
  });
  const data = (await res.json()) as { token?: string; wallet?: string; profile?: { wallet?: string } | null; error?: string };
  if (!res.ok || !data.token) throw new Error(data.error ?? 'Could not start a guest session');
  const wallet = data.wallet || data.profile?.wallet || existing?.wallet || '';
  writeStoredSession(data.token, wallet);
  return { token: data.token, wallet, profile: data.profile ?? null };
}
