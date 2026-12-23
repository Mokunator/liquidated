/** Token chats attract scammers, so links and addresses never get through, and
 * the server decides that rather than the page. */

const MAX_LENGTH = 120;
const TLDS = 'com|net|org|io|xyz|gg|fun|app|me|co|ru|cc|link|site|online|shop|finance|dev|info|top|live|club|pro|vip|art|tech|store|space|bio|ly|to';
const LINK = new RegExp(`https?:|www\\.|\\b[a-z0-9-]{2,}\\.(?:${TLDS})\\b|\\b(?:t\\.me|discord\\.gg|telegram|whatsapp)\\b`, 'i');
// Spelled out or spaced apart. Only endings that aren't also English words, so
// a full stop before "to" or "me" is just a full stop.
const DISGUISED = /\b[a-z0-9-]{2,}\s*(?:\.|\(dot\)|\[dot\]|\sdot\s)\s*(?:com|net|org|io|xyz|gg|finance|ru|cc)\b/i;
const ADDRESS = /0x[a-f0-9]{16,}|[1-9A-HJ-NP-Za-km-z]{26,}/i;

// Kept out of plain sight in the source. Matched against whole words only, so
// ordinary words that happen to contain one are left alone.
const BLOCKED = new Set([
  'avttre', 'avttn', 'snttbg', 'snt', 'xvxr', 'ergneq', 'genaal', 'puvax', 'fcvp', 'jrgonpx', 'pbba', 'qlxr', 'xlf',
].map(word => word.replace(/[a-z]/g, c => String.fromCharCode((c.charCodeAt(0) - 84) % 26 + 97))).map(squeeze));
const LEET: Record<string, string> = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', '@': 'a', $: 's', '!': 'i' };

function squeeze(word: string): string {
  return word.replace(/(.)\1+/g, '$1');
}

function offensive(token: string): boolean {
  const plain = squeeze(token.toLowerCase().replace(/[013457@$!]/g, c => LEET[c]!).replace(/[^a-z]/g, ''));
  return BLOCKED.has(plain) || plain.length > 3 && BLOCKED.has(plain.replace(/(?:s|z|ed)$/, ''));
}

/** An address broken up with spaces: several chunks of random-looking letters and digits. */
function scattered(tokens: string[]): boolean {
  let length = 0;
  for (const t of tokens) if (t.length > 4 && /\d/.test(t) && /[a-z]/.test(t) && /[A-Z]/.test(t)) length += t.length;
  return length >= 26;
}

export type Verdict = { text: string } | { notice: string };

export function screen(raw: string): Verdict | null {
  // Control, zero-width and direction marks can hide or reverse what is written.
  const text = raw.normalize('NFKC').replace(/[\p{C}\u2028\u2029]/gu, '').replace(/\s+/g, ' ').trim().slice(0, MAX_LENGTH);
  if (!text) return null;
  const tokens = text.split(' ');
  if (LINK.test(text) || DISGUISED.test(text)) return { notice: 'Links aren’t allowed in chat.' };
  if (ADDRESS.test(text) || scattered(tokens)) return { notice: 'Contract and wallet addresses aren’t allowed in chat.' };
  // "s p a c e d" letters are read as one word.
  if (offensive(tokens.filter(t => t.length === 1).join(''))) return { notice: 'Keep it clean.' };
  return { text: tokens.map(t => offensive(t) ? '*'.repeat(t.length) : t).join(' ') };
}

class Bucket {
  private tokens: number;
  private at: number;
  private readonly burst: number;
  private readonly perSecond: number;
  constructor(burst: number, perSecond: number, now: number) {
    this.tokens = this.burst = burst;
    this.perSecond = perSecond;
    this.at = now;
  }
  take(now: number): boolean {
    this.tokens = Math.min(this.burst, this.tokens + (now - this.at) / 1000 * this.perSecond);
    this.at = now;
    if (this.tokens < 1) return false;
    this.tokens--;
    return true;
  }
  idle(now: number): boolean { return now - this.at > 120_000; }
}

/** Guest accounts are free, so the address they connect from is limited too. */
export class ChatGuard {
  private readonly people = new Map<string, Bucket>();
  private readonly places = new Map<string, Bucket>();
  private readonly last = new Map<string, { text: string; at: number }>();
  private swept = 0;

  check(wallet: string, ip: string, raw: string, now: number): Verdict | null {
    this.sweep(now);
    const verdict = screen(raw);
    if (!verdict || 'notice' in verdict) return verdict;
    const said = this.last.get(wallet);
    if (said && now - said.at < 20_000 && said.text === verdict.text.toLowerCase()) return { notice: 'You just said that.' };
    if (!this.bucket(this.people, wallet, 4, 0.45, now).take(now) || !this.bucket(this.places, ip, 10, 1.5, now).take(now)) {
      return { notice: 'Slow down a little.' };
    }
    this.last.set(wallet, { text: verdict.text.toLowerCase(), at: now });
    return verdict;
  }

  private bucket(map: Map<string, Bucket>, key: string, burst: number, rate: number, now: number): Bucket {
    let bucket = map.get(key);
    if (!bucket) map.set(key, bucket = new Bucket(burst, rate, now));
    return bucket;
  }

  private sweep(now: number): void {
    if (now - this.swept < 60_000) return;
    this.swept = now;
    for (const map of [this.people, this.places]) for (const [key, bucket] of map) if (bucket.idle(now)) map.delete(key);
    for (const [key, { at }] of this.last) if (now - at > 20_000) this.last.delete(key);
  }
}
