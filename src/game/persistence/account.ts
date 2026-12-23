import type { PlayerProfile } from '../../net/protocol.ts';
import {
  apiBase, clearStoredSession, connectPhantom, fetchSessionProfile, readStoredSession, verifyLogin, writeStoredSession,
} from '../../net/wallet.ts';
import { cleanOutfit, defaultOutfit, isFree, type Outfit } from '../cosmetics/catalog.ts';
import { FREE_PRIMARIES } from '../modes.ts';
import { SECONDARY_IDS, type WeaponId } from '../types.ts';

export const BOARDS = ['weekly', 'ranked', 'gauntlet'] as const;
export type BoardId = typeof BOARDS[number];
export interface BoardRow {
  callsign: string;
  value: number;
  detail?: string;
}

function read<T>(key: string, fallback: T): T {
  try { return JSON.parse(localStorage.getItem(key) ?? 'null') ?? fallback; }
  catch { return fallback; }
}

function save(key: string, data: unknown): void {
  try { localStorage.setItem(key, JSON.stringify(data)); }
  catch { /* A full or private store must not interrupt a match. */ }
}

/** HTTP and storage live outside the simulation. Only one POST is in flight
 * at a time so a slower save cannot undo a later choice. What this keeps is a
 * copy: levels, items and ratings are only ever decided by the server. */
export class Account {
  private token = '';
  private writes: Promise<unknown> = Promise.resolve();
  private saving = 0;
  private readonly signal: AbortSignal;
  profile: PlayerProfile | null = null;
  wallet = '';
  primary: WeaponId = 'rifle';
  secondary: WeaponId = 'pistol';
  outfit: Outfit = defaultOutfit();
  /** Best Gauntlet run on this device. */
  best = 0;
  readonly boards: Record<BoardId, BoardRow[] | null> = { weekly: null, ranked: null, gauntlet: null };

  constructor(signal: AbortSignal) {
    this.signal = signal;
    const saved = read<{ primary?: WeaponId; secondary?: WeaponId; outfit?: unknown }>('liquidated.loadout', {});
    if (saved.primary && FREE_PRIMARIES.includes(saved.primary)) this.primary = saved.primary;
    if (saved.secondary && SECONDARY_IDS.includes(saved.secondary)) this.secondary = saved.secondary;
    if (saved.outfit) this.outfit = cleanOutfit(saved.outfit);
  }

  get sessionToken(): string { return this.token; }
  get guest(): boolean { return this.wallet.startsWith('guest_'); }
  owns(id: string): boolean { return isFree(id) || !!this.profile?.items.includes(id); }

  async restore(redirect = true): Promise<boolean> {
    const session = readStoredSession();
    const result = session && await fetchSessionProfile(session.token, this.signal);
    if (this.signal.aborted) return false;
    if (!session || !result) {
      if (session) clearStoredSession();
      if (redirect) location.replace('/');
      return false;
    }
    this.token = session.token;
    this.wallet = result.wallet || session.wallet;
    if (this.wallet) writeStoredSession(this.token, this.wallet);
    if (result.profile) this.apply(result.profile as PlayerProfile);
    return true;
  }

  /** A results refresh must never sign the player out or navigate away. */
  async reloadProfile(): Promise<void> {
    const token = this.token;
    if (!token || this.signal.aborted) return;
    const result = await fetchSessionProfile(token, this.signal).catch(() => null);
    if (result?.profile && !this.signal.aborted && token === this.token) this.apply(result.profile as PlayerProfile);
  }

  private apply(profile: PlayerProfile): void {
    this.profile = profile;
    this.best = Math.max(this.best, read(`liquidated.best.${this.wallet}`, 0));
    // A look still on its way to the server is newer than the copy coming back.
    if (!this.saving) this.outfit = cleanOutfit(profile.outfit);
    this.saveLoadout();
  }

  /** Prove a wallet, bringing along everything earned as a guest. */
  async link(): Promise<{ merged: boolean }> {
    const guest = this.guest ? this.token : undefined;
    const signed = await connectPhantom();
    const { token, profile, merged } = await verifyLogin(signed.wallet, signed.nonce, signed.signature, guest);
    this.token = token;
    this.wallet = signed.wallet;
    writeStoredSession(token, signed.wallet);
    if (profile) this.apply(profile as PlayerProfile);
    else this.profile = null;
    return { merged };
  }

  async available(callsign: string): Promise<boolean> {
    const res = await fetch(`${apiBase()}/profile/check?callsign=${encodeURIComponent(callsign)}`, { signal: this.signal });
    if (!res.ok) throw new Error('Could not check callsign');
    return Boolean((await res.json()).available);
  }

  private post<T>(endpoint: string, payload: object): Promise<T> {
    const body = JSON.stringify({ ...payload, token: this.token });
    const request = this.writes.then(async () => {
      const res = await fetch(`${apiBase()}/${endpoint}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body, signal: this.signal,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? 'Save failed');
      return data as T;
    });
    this.writes = request.catch(() => undefined);
    return request;
  }

  /** Also how a callsign is changed later. */
  async create(callsign: string): Promise<void> {
    const { profile } = await this.post<{ profile: PlayerProfile }>('profile', { callsign, outfit: this.outfit });
    this.apply(profile);
  }

  saveLoadout(): void {
    const { primary, secondary, outfit } = this;
    save('liquidated.loadout', { primary, secondary, outfit });
  }

  /** Wear it now, then tell the server. The server refuses anything not owned. */
  async wear(outfit: Outfit): Promise<void> {
    this.outfit = cleanOutfit(outfit, id => this.owns(id));
    this.saveLoadout();
    if (!this.profile) return;
    this.saving++;
    try { await this.post('outfit', { outfit: this.outfit }); }
    finally { this.saving--; }
  }

  /** Ends at the one switched-off payment step on the server, for now. */
  async buy(what: { item: string } | { bundle: string }): Promise<void> {
    const { profile } = await this.post<{ profile: PlayerProfile }>('shop/buy', what);
    this.apply(profile);
  }

  async board(id: BoardId): Promise<BoardRow[] | null> {
    try {
      const res = await fetch(`${apiBase()}/leaderboard?board=${id}`, { signal: this.signal });
      if (!res.ok) throw new Error('Board unavailable');
      this.boards[id] = (await res.json()).rows;
    } catch { /* Keep showing whatever was there. */ }
    return this.boards[id];
  }

  /** The Gauntlet runs on this machine, so a run earns a place on its own board and nothing else. */
  async submitRun(score: number): Promise<void> {
    if (!this.profile || score <= 0) return;
    this.best = Math.max(score, this.best);
    save(`liquidated.best.${this.wallet}`, this.best);
    try { this.boards.gauntlet = (await this.post<{ rows: BoardRow[] }>('leaderboard', { score })).rows; }
    catch { /* The next run tries again. */ }
  }
}
