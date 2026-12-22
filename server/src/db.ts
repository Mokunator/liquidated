import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { emptyStats, type PlayerProfile } from '../../src/net/protocol.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', 'data');
const file = join(root, 'profiles.json');

interface Store {
  profiles: Record<string, PlayerProfile>;
}

const guests = new Map<string, PlayerProfile>();

export function isGuestWallet(wallet: string): boolean {
  return wallet.startsWith('guest_');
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
  return guests.get(wallet) ?? load().profiles[wallet] ?? null;
}

export function callsignTaken(callsign: string, exceptWallet?: string): boolean {
  const needle = callsign.toLowerCase();
  const saved = Object.values(load().profiles).some((p) => p.callsign.toLowerCase() === needle && p.wallet !== exceptWallet);
  const guest = [...guests.values()].some((p) => p.callsign.toLowerCase() === needle && p.wallet !== exceptWallet);
  return saved || guest;
}

export function saveProfile(profile: PlayerProfile): PlayerProfile {
  if (isGuestWallet(profile.wallet)) {
    guests.set(profile.wallet, profile);
    return profile;
  }
  const store = load();
  store.profiles[profile.wallet] = profile;
  save(store);
  return profile;
}

export function createGuestProfile(cosmetics: Pick<PlayerProfile, 'visor' | 'armor' | 'headgear'>): PlayerProfile {
  const wallet = `guest_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`;
  let callsign = `Guest${Math.floor(1000 + Math.random() * 9000)}`;
  for (let i = 0; i < 8 && callsignTaken(callsign); i++) {
    callsign = `Guest${Math.floor(1000 + Math.random() * 9000)}`;
  }
  return saveProfile({
    wallet,
    callsign,
    visor: cosmetics.visor,
    armor: cosmetics.armor,
    headgear: cosmetics.headgear,
    stats: emptyStats(),
  });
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
  if (isGuestWallet(wallet)) return;
  const profile = getProfile(wallet);
  if (!profile) return;
  profile.stats.liquidations += delta.liquidations ?? 0;
  profile.stats.deaths += delta.deaths ?? 0;
  profile.stats.headshots += delta.headshots ?? 0;
  profile.stats.wins += delta.wins ?? 0;
  profile.stats.matches += delta.matches ?? 0;
  saveProfile(profile);
}
