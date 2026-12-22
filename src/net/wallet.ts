import bs58 from 'bs58';
import nacl from 'tweetnacl';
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

export async function verifyLogin(wallet: string, nonce: string, signature: string): Promise<{ token: string; profile: unknown }> {
  const res = await fetch(`${apiBase()}/auth/verify`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ wallet, nonce, signature }),
  });
  const data = (await res.json()) as { token?: string; profile?: unknown; error?: string };
  if (!res.ok || !data.token) throw new Error(data.error ?? 'Login failed');
  return { token: data.token, profile: data.profile ?? null };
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

export async function connectMockWallet(): Promise<SignedLogin> {
  const stored = localStorage.getItem('liquidated.mockWallet');
  const secret = stored ? bs58.decode(stored) : nacl.sign.keyPair().secretKey;
  if (!stored) localStorage.setItem('liquidated.mockWallet', bs58.encode(secret));
  const pair = nacl.sign.keyPair.fromSecretKey(secret);
  const wallet = bs58.encode(pair.publicKey);
  const nonce = await requestNonce(wallet);
  const signature = nacl.sign.detached(new TextEncoder().encode(authMessage(wallet, nonce)), pair.secretKey);
  return { wallet, nonce, signature: bs58.encode(signature) };
}

export function truncateWallet(wallet: string): string {
  if (wallet.length < 10) return wallet;
  return `${wallet.slice(0, 4)}...${wallet.slice(-4)}`;
}
