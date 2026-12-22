import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { Identity } from './sim.ts';

/** The primary signs an admission, not a bearer session for every region.
 * No token in the URL, and no primary round trip in the simulation loop. */
export class Tickets {
  private readonly key: Buffer;
  private readonly spent = new Map<string, number>();

  constructor(key: string | undefined) {
    this.key = key ? Buffer.from(key) : randomBytes(32);
  }

  issue(identity: Identity, region: string, owner = ''): string {
    const { wallet, callsign, visor, armor, headgear } = identity;
    const payload = Buffer.from(JSON.stringify({
      identity: { wallet, callsign, visor, armor, headgear },
      region, owner, expires: Date.now() + 30_000, id: randomBytes(16).toString('hex'),
    })).toString('base64url');
    return `${payload}.${createHmac('sha256', this.key).update(payload).digest('base64url')}`;
  }

  redeem(ticket: string, region: string, owner = ''): Identity | null {
    const [payload, mac, extra] = ticket.split('.');
    if (!payload || !mac || extra !== undefined) return null;
    const expected = createHmac('sha256', this.key).update(payload).digest();
    const given = Buffer.from(mac, 'base64url');
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
    const claim = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    const now = Date.now();
    for (const [id, expires] of this.spent) if (expires <= now) this.spent.delete(id);
    if (claim.region !== region || claim.owner !== owner || claim.expires <= now || this.spent.has(claim.id)) return null;
    this.spent.set(claim.id, claim.expires);
    return claim.identity;
  }
}
