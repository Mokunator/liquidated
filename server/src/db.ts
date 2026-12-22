import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { emptyStats, type PlayerProfile } from '../../src/net/protocol.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', 'data');
const file = join(root, 'profiles.json');

interface Store {
  profiles: Record<string, PlayerProfile>;
}

function load(): Store {
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as Store;
  } catch {
    return { profiles: {} };
  }
}

function save(store: Store): void {
  mkdirSync(root, { recursive: true });
  writeFileSync(file, JSON.stringify(store, null, 2));
}

export function getProfile(wallet: string): PlayerProfile | null {
  return load().profiles[wallet] ?? null;
}

export function callsignTaken(callsign: string, exceptWallet?: string): boolean {
  const needle = callsign.toLowerCase();
  return Object.values(load().profiles).some((p) => p.callsign.toLowerCase() === needle && p.wallet !== exceptWallet);
}

export function saveProfile(profile: PlayerProfile): PlayerProfile {
  const store = load();
  store.profiles[profile.wallet] = profile;
  save(store);
  return profile;
}

export function ensureProfile(wallet: string, callsign: string, cosmetics: Pick<PlayerProfile, 'visor' | 'armor' | 'headgear'>): PlayerProfile {
  const existing = getProfile(wallet);
  if (existing) return existing;
  return saveProfile({
    wallet,
    callsign,
    visor: cosmetics.visor,
    armor: cosmetics.armor,
    headgear: cosmetics.headgear,
    stats: emptyStats(),
  });
}

export function addStats(wallet: string, delta: Partial<PlayerProfile['stats']>): void {
  const profile = getProfile(wallet);
  if (!profile) return;
  profile.stats.liquidations += delta.liquidations ?? 0;
  profile.stats.deaths += delta.deaths ?? 0;
  profile.stats.headshots += delta.headshots ?? 0;
  profile.stats.wins += delta.wins ?? 0;
  profile.stats.matches += delta.matches ?? 0;
  saveProfile(profile);
}
