import { isAbsolute } from 'node:path';

const env = process.env;
const production = env.NODE_ENV === 'production';
const role = env.LIQUIDATED_ROLE ?? 'local';
const slug = /^[a-z0-9][a-z0-9-]{0,31}$/;
const loopback = /^https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/;

function list(value?: string): string[] {
  return value?.split(',').map(v => v.trim()).filter(Boolean) ?? [];
}

function origin(value: string): string {
  const u = new URL(value);
  if ((u.protocol !== 'https:' && (production || !loopback.test(u.origin))) ||
      u.username || u.password || u.search || u.hash || u.pathname !== '/') {
    throw new Error('Expected an HTTPS origin without path or credentials.');
  }
  return u.origin;
}

if (role !== 'arena' && role !== 'primary' && (role !== 'local' || production)) {
  throw new Error('Set LIQUIDATED_ROLE=primary or arena. Combined local mode is development only.');
}
const region = env.ARENA_REGION || (role === 'local' ? 'local' : '');
const regions = role === 'primary' ? list(env.ARENA_REGIONS) : [region];
if (!regions.length || !regions.every(id => slug.test(id)) || new Set(regions).size !== regions.length) {
  throw new Error('Set unique lowercase ARENA_REGIONS on the primary and one ARENA_REGION per arena.');
}
const origins = new Set(list(env.ALLOWED_ORIGINS).map(origin));
const secret = env.ARENA_SECRET;
if (role !== 'local') {
  if (!secret || Buffer.byteLength(secret) < 32) throw new Error('Set a shared ARENA_SECRET of at least 32 bytes.');
  if (!origins.size) throw new Error('ALLOWED_ORIGINS must include the static site.');
  if (role === 'primary' && !isAbsolute(env.LIQUIDATED_DATA_DIR ?? '')) {
    throw new Error('Mount the ledger at an absolute LIQUIDATED_DATA_DIR.');
  }
  if (role === 'arena' && !env.PRIMARY_API_URL) throw new Error('Set PRIMARY_API_URL on the arena.');
}

export const config = {
  role, region, regions, secret,
  primary: role === 'arena' ? origin(env.PRIMARY_API_URL!) : '',
  port: Number(env.PORT ?? 8080),
  allows(value: string | undefined) {
    return value ? origins.has(value) || (role === 'local' && loopback.test(value)) : !production;
  },
};
