import { DEFAULT_COSMETICS, VISOR_COLORS, type Cosmetics, type PlayerProfile } from '../../net/protocol.ts';
import { apiBase, clearStoredSession, fetchSessionProfile, readStoredSession, writeStoredSession } from '../../net/wallet.ts';
import { PRIMARY_IDS, SECONDARY_IDS, WEAPON_IDS, type WeaponId } from '../types.ts';
import { applyXp } from './progression.ts';

export interface BoardEntry {
  callsign: string;
  score: number;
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
 * at a time so a slower cosmetic save cannot undo a later selection. */
export class Account {
  private token = '';
  private writes: Promise<unknown> = Promise.resolve();
  private readonly signal: AbortSignal;
  profile: PlayerProfile | null = null;
  wallet = '';
  primary: WeaponId = 'rifle';
  secondary: WeaponId = 'pistol';
  showcase: WeaponId = 'rifle';
  cosmetics = { ...DEFAULT_COSMETICS };
  offline = false;
  best = 0;
  rows: BoardEntry[] = [];

  constructor(signal: AbortSignal) {
    this.signal = signal;
    const saved = read<{ primary?: WeaponId; secondary?: WeaponId; showcase?: WeaponId; cosmetics?: Cosmetics }>('liquidated.loadout', {});
    if (saved.primary && PRIMARY_IDS.includes(saved.primary)) this.primary = saved.primary;
    if (saved.secondary && SECONDARY_IDS.includes(saved.secondary)) this.secondary = saved.secondary;
    this.showcase = saved.showcase && WEAPON_IDS.includes(saved.showcase) ? saved.showcase : this.primary;
    const c = saved.cosmetics;
    if (c && Object.hasOwn(VISOR_COLORS, c.visor) && ['obsidian', 'carbon', 'desert', 'arctic'].includes(c.armor)
        && ['helmet', 'hood', 'cyber'].includes(c.headgear)) this.cosmetics = c;
  }

  get accent(): number { return VISOR_COLORS[this.cosmetics.visor]; }
  get sessionToken(): string { return this.token; }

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
    if (!result?.profile || this.signal.aborted || token !== this.token) return;
    const best = this.best;
    this.apply(result.profile as PlayerProfile);
    this.best = Math.max(best, this.best);
  }

  private apply(profile: PlayerProfile): void {
    profile.stats.level ??= 1;
    profile.stats.xp ??= 0;
    applyXp(profile.stats, 0);
    this.profile = profile;
    this.best = read(`liquidated.best.${this.wallet}`, 0);
    this.cosmetics = { visor: profile.visor, armor: profile.armor, headgear: profile.headgear };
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

  async create(callsign: string): Promise<void> {
    const { profile } = await this.post<{ profile: PlayerProfile }>('profile', { callsign, ...this.cosmetics });
    this.apply(profile);
    this.saveLoadout();
  }

  saveLoadout(): void {
    const { primary, secondary, showcase, cosmetics } = this;
    save('liquidated.loadout', { primary, secondary, showcase, cosmetics });
  }

  async saveAppearance(): Promise<void> {
    this.saveLoadout();
    if (!this.profile) return;
    Object.assign(this.profile, this.cosmetics);
    await this.post('profile', { callsign: this.profile.callsign, ...this.cosmetics });
  }

  async refreshBoard(): Promise<void> {
    try {
      const res = await fetch(`${apiBase()}/leaderboard`, { signal: this.signal });
      if (!res.ok) throw new Error('Ledger unavailable');
      this.rows = (await res.json()).rows.slice(0, 10);
      const personal = this.rows.find(row => row.callsign === this.profile?.callsign);
      if (personal) this.best = Math.max(this.best, personal.score);
      this.offline = false;
    } catch {
      this.offline = true;
      this.rows = read<BoardEntry[]>('liquidated.board', []);
    }
  }

  async bank(score: number, final: boolean, kills: number, headshots: number): Promise<void> {
    if (!this.profile) return;
    const { stats, callsign } = this.profile;
    stats.liquidations += kills;
    stats.headshots += headshots;
    if (final) stats.deaths++;
    stats.matches++;
    this.best = Math.max(score, this.best);
    save(`liquidated.best.${this.wallet}`, this.best);
    const local = read<BoardEntry[]>('liquidated.board', []);
    const previous = local.find(row => row.callsign === callsign);
    if (previous) previous.score = Math.max(previous.score, score);
    else if (score) local.push({ callsign, score });
    local.sort((a, b) => b.score - a.score);
    save('liquidated.board', local.slice(0, 10));
    save('liquidated.xp', { level: stats.level, xp: stats.xp });
    try {
      const data = await this.post<{ rows: BoardEntry[] }>('leaderboard', {
        score, win: false, final, retired: !final, liquidations: kills, headshots,
        level: stats.level, xp: stats.xp,
      });
      this.rows = data.rows.slice(0, 10);
      this.offline = false;
    } catch {
      this.rows = local.slice(0, 10);
      this.offline = true;
    }
  }
}
