import { WEAPON_IDS, type WeaponId } from '../types.ts';

/** The one item list. The client draws from it, the server checks against it. */
export const SLOTS = ['hair', 'hat', 'face', 'top', 'bottoms', 'shoes', 'back', 'gloves', 'effect'] as const;
export type Slot = typeof SLOTS[number];
export type ItemSlot = Slot | 'skin';
export const SLOT_NAMES: Record<ItemSlot, string> = {
  hair: 'Hair', hat: 'Hats', face: 'Face', top: 'Tops', bottoms: 'Bottoms', shoes: 'Shoes', back: 'Back',
  gloves: 'Gloves', effect: 'Kill effects', skin: 'Gun skins',
};

/** For a single item, rather than the shelf it sits on. */
export const SLOT_NAME: Record<ItemSlot, string> = { ...SLOT_NAMES, hat: 'Hat', top: 'Top', effect: 'Kill effect', skin: 'Gun skin' };

export const RARITIES = ['common', 'rare', 'epic', 'legendary'] as const;
export type Rarity = typeof RARITIES[number];
/** In $LIQD. One table, because the right numbers depend on where the token trades. */
export const PRICES: Record<Rarity, number> = { common: 5_000, rare: 20_000, epic: 60_000, legendary: 180_000 };
/** The one switch for the whole shop. Flip it when `charge()` on the server can take $LIQD. */
export const PAYMENTS_OPEN: boolean = false;
export const RARITY_COLORS: Record<Rarity, number> = { common: 0x9fb1c1, rare: 0x4aa8ff, epic: 0xb277ff, legendary: 0xefb50e };

/** free: everybody has it. level: earned by playing. shop: tried on now, sold once payments open. */
export type Source = 'free' | 'level' | 'shop';
export interface Item {
  id: string;
  name: string;
  slot: ItemSlot;
  rarity: Rarity;
  source: Source;
  level: number;
  blurb: string;
}

export interface Outfit extends Record<Slot, string> {
  /** Indexes into the free skin tones and hair dyes. */
  tone: number;
  dye: number;
  skins: Partial<Record<WeaponId, string>>;
}

export const NONE = 'none';
export const TONES = [0xf3cfae, 0xe3b088, 0xc98d61, 0xa56c43, 0x7a4a2c, 0x4f2f1f] as const;
export const DYES = [0x2b2220, 0x5c3a22, 0x9a5b2c, 0xd9b063, 0xe8e3da, 0xb43a2f, 0x3f8fd1, 0xc95fb8] as const;

type Row = [id: string, name: string, rarity: Rarity, source: Source | number, blurb: string];
const table: Record<ItemSlot, Row[]> = {
  hair: [
    ['crop', 'Textured Crop', 'common', 'free', 'Low effort, high standards.'],
    ['buzz', 'Buzz Cut', 'common', 'free', 'Nothing to grab.'],
    ['spikes', 'Spikes', 'common', 'free', 'Still in fashion somewhere.'],
    ['long', 'Long Hair', 'common', 'free', 'Flows on every flick.'],
    ['bun', 'Top Knot', 'common', 'free', 'Out of the way, on top of it all.'],
    ['mohawk', 'Mohawk', 'common', 'free', 'Adds nothing to your hitbox. Honest.'],
    ['afro', 'Afro', 'common', 'free', 'Soft landing.'],
  ],
  hat: [
    ['snapback', 'Snapback', 'common', 'free', 'Brim forward. Always.'],
    ['beanie', 'Beanie', 'common', 'free', 'Warm head, cold aim.'],
    ['bucket', 'Bucket Hat', 'common', 3, 'Shade on demand.'],
    ['helmet', 'Strike Helmet', 'rare', 5, 'Standard issue, first generation.'],
    ['headset', 'Headset', 'rare', 8, 'You heard them first.'],
    ['hood', 'Shadow Hood', 'rare', 14, 'Seen last.'],
    ['cyber', 'Cyber Helm', 'epic', 30, 'Finned, sealed and wired in.'],
    ['outlaw', 'Outlaw Hat', 'rare', 'shop', 'This rooftop ain’t big enough.'],
    ['tophat', 'Top Hat', 'epic', 'shop', 'Dressed for the occasion.'],
    ['horns', 'Bull Horns', 'epic', 'shop', 'Charge first.'],
    ['bear', 'Bear Hat', 'epic', 'shop', 'Do not poke.'],
    ['crown', 'Crown', 'legendary', 'shop', 'Heavy. Worth it.'],
    ['halo', 'Halo', 'legendary', 'shop', 'It hums if you listen.'],
  ],
  face: [
    ['shades', 'Shades', 'common', 'free', 'Never look back at the explosion.'],
    ['bandana', 'Bandana', 'common', 2, 'Tie it tight.'],
    ['patch', 'Eyepatch', 'common', 6, 'Depth perception is overrated.'],
    ['gasmask', 'Gas Mask', 'rare', 18, 'Breathe easy.'],
    ['laser', 'Laser Visor', 'epic', 36, 'One line, edge to edge.'],
    ['pixel', 'Pixel Shades', 'rare', 'shop', 'Deal with it.'],
    ['kitsune', 'Kitsune Mask', 'epic', 'shop', 'Smiles while you miss.'],
  ],
  top: [
    ['tee', 'Plain Tee', 'common', 'free', 'Where everyone starts.'],
    ['hoodie', 'Hoodie', 'common', 'free', 'Pockets for days.'],
    ['jersey', 'Jersey 07', 'common', 4, 'First name on the team sheet.'],
    ['obsidian', 'Obsidian Plates', 'rare', 7, 'The original carrier.'],
    ['bomber', 'Bomber Jacket', 'rare', 11, 'Zipped to the collar.'],
    ['carbon', 'Carbon Plates', 'rare', 20, 'Woven, pressed, painted grey.'],
    ['flannel', 'Flannel Shirt', 'rare', 'shop', 'Smells faintly of sawdust.'],
    ['puffer', 'Puffer Jacket', 'rare', 'shop', 'More air than jacket.'],
    ['desert', 'Desert Plates', 'rare', 'shop', 'Sun-bleached and sand-proof.'],
    ['arctic', 'Arctic Plates', 'rare', 'shop', 'For the coldest lobbies.'],
    ['suit', 'Tailored Suit', 'epic', 'shop', 'Two buttons. Fasten one.'],
    ['gilded', 'Gilded Plates', 'legendary', 'shop', 'Twenty-four carats. Zero subtlety.'],
  ],
  bottoms: [
    ['trousers', 'Plain Trousers', 'common', 'free', 'They’re trousers.'],
    ['joggers', 'Joggers', 'common', 'free', 'Built for the slide.'],
    ['shorts', 'Shorts', 'common', 9, 'Weather permitting.'],
    ['greaves', 'Armoured Legs', 'rare', 10, 'Knee pads included.'],
    ['cargos', 'Cargo Trousers', 'rare', 16, 'Six pockets, one of them useful.'],
    ['slacks', 'Suit Trousers', 'rare', 'shop', 'Pressed this morning.'],
    ['gildedlegs', 'Gilded Greaves', 'legendary', 'shop', 'Goes with the plates.'],
  ],
  shoes: [
    ['sneakers', 'Sneakers', 'common', 'free', 'Fresh out of the box.'],
    ['combat', 'Combat Boots', 'common', 'free', 'Break them in on someone.'],
    ['hightops', 'High-Tops', 'common', 13, 'Ankle support for slide-hoppers.'],
    ['rockets', 'Rocket Boots', 'epic', 40, 'Purely decorative. Sadly.'],
    ['sliders', 'Socks & Sliders', 'rare', 'shop', 'Confidence, bottled.'],
    ['polished', 'Polished Shoes', 'rare', 'shop', 'See your face in them.'],
    ['goldkicks', 'Gold Kicks', 'legendary', 'shop', 'Keep them off the grass.'],
  ],
  back: [
    ['backpack', 'Backpack', 'common', 12, 'Mostly snacks.'],
    ['blades', 'Twin Blades', 'rare', 22, 'For show. The third one isn’t.'],
    ['jetpack', 'Jetpack', 'epic', 44, 'Out of fuel since forever.'],
    ['loot', 'Loot Bag', 'rare', 'shop', 'Don’t ask.'],
    ['cape', 'Crimson Cape', 'epic', 'shop', 'Catches the wind when you run.'],
    ['wings', 'Neon Wings', 'legendary', 'shop', 'Grounded, beautifully.'],
  ],
  gloves: [
    ['fingerless', 'Fingerless Gloves', 'common', 'free', 'Grip and feel.'],
    ['tactical', 'Tactical Gloves', 'common', 15, 'Hard knuckles, first generation.'],
    ['neon', 'Neon Gloves', 'rare', 24, 'Your hands, highlighted.'],
    ['midas', 'Midas Gloves', 'epic', 'shop', 'Everything you hold.'],
  ],
  effect: [
    ['coins', 'Coin Burst', 'common', 'free', 'They drop everything.'],
    ['confetti', 'Confetti', 'rare', 17, 'A small celebration.'],
    ['inferno', 'Inferno', 'epic', 28, 'Leaves a mark.'],
    ['pixels', 'Pixel Pop', 'rare', 'shop', 'Low resolution goodbye.'],
    ['bolt', 'Thunderbolt', 'epic', 'shop', 'From a clear sky.'],
    ['blackhole', 'Black Hole', 'legendary', 'shop', 'Nothing left behind.'],
  ],
  skin: [
    ['woodland', 'Woodland', 'common', 'free', 'Useless on a rooftop.'],
    ['weave', 'Carbon Weave', 'rare', 19, 'Light, stiff and very grey.'],
    ['glitch', 'Glitch', 'epic', 25, 'Have you tried turning it off?'],
    ['gold', 'Liquid Gold', 'legendary', 50, 'Molten, and always moving.'],
    ['tiger', 'Crimson Tiger', 'rare', 'shop', 'Stripes earned elsewhere.'],
    ['lava', 'Lava', 'epic', 'shop', 'Warm to the touch.'],
    ['plasma', 'Plasma', 'epic', 'shop', 'Contained. Mostly.'],
    ['holo', 'Hologram', 'epic', 'shop', 'Barely there.'],
    ['galaxy', 'Galaxy', 'legendary', 'shop', 'A few billion stars per barrel.'],
    ['chart', 'Candlestick', 'legendary', 'shop', 'Live from the barrel. Not financial advice.'],
  ],
};

export const CATALOG: readonly Item[] = (Object.keys(table) as ItemSlot[]).flatMap(slot =>
  table[slot].map(([id, name, rarity, source, blurb]) => ({
    id, name, slot, rarity, blurb,
    source: typeof source === 'number' ? 'level' as const : source, level: typeof source === 'number' ? source : 0,
  })));

const byId = new Map(CATALOG.map(item => [item.id, item]));
export const itemOf = (id: string): Item | undefined => byId.get(id);
export const itemsIn = (slot: ItemSlot): Item[] => CATALOG.filter(item => item.slot === slot);
export const priceOf = (item: Item): number => PRICES[item.rarity];

/** Items gained by moving from one level to another. */
export function rewardsBetween(from: number, to: number): Item[] {
  return CATALOG.filter(item => item.source === 'level' && item.level > from && item.level <= to)
    .sort((a, b) => a.level - b.level);
}

export interface Bundle { id: string; name: string; blurb: string; items: readonly string[] }
export const BUNDLE_DISCOUNT = 0.2;
export const BUNDLES: readonly Bundle[] = [
  { id: 'highroller', name: 'High Roller', blurb: 'The full suit, polished to the toes.', items: ['tophat', 'suit', 'slacks', 'polished'] },
  { id: 'royal', name: 'Royalty', blurb: 'Gold from head to foot.', items: ['crown', 'gilded', 'gildedlegs', 'goldkicks', 'midas'] },
  { id: 'offduty', name: 'Off Duty', blurb: 'Just popped out for milk.', items: ['pixel', 'puffer', 'sliders'] },
  { id: 'frontier', name: 'Frontier', blurb: 'Wanted in three arenas.', items: ['outlaw', 'flannel', 'loot'] },
  { id: 'whiteout', name: 'Whiteout', blurb: 'Hard to see. Harder to hit.', items: ['kitsune', 'arctic', 'holo'] },
];
export function bundlePrice(bundle: Bundle): number {
  const full = bundle.items.reduce((sum, id) => sum + priceOf(itemOf(id)!), 0);
  return Math.round(full * (1 - BUNDLE_DISCOUNT) / 1000) * 1000;
}

/** The same four items for everybody, changing at midnight UTC. */
export function featured(day: number): Item[] {
  const pool = CATALOG.filter(item => item.source === 'shop' && item.rarity !== 'common');
  const picks: Item[] = [];
  let seed = Math.imul(day + 1, 2654435761) >>> 0;
  while (picks.length < 4) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const item = pool[(seed >>> 8) % pool.length]!;
    if (!picks.includes(item) && !picks.some(p => p.slot === item.slot)) picks.push(item);
  }
  return picks;
}
export const dayNumber = (now = Date.now()): number => Math.floor(now / 86_400_000);

export function defaultOutfit(): Outfit {
  return {
    tone: 1, dye: 1, hair: 'crop', hat: NONE, face: NONE, top: 'tee', bottoms: 'trousers', shoes: 'sneakers',
    back: NONE, gloves: NONE, effect: 'coins', skins: {},
  };
}

const REQUIRED: ReadonlySet<Slot> = new Set(['top', 'bottoms', 'shoes', 'effect']);
export const canBeBare = (slot: Slot): boolean => !REQUIRED.has(slot);

/** Untrusted input to a complete outfit. Unknown or misplaced items fall back
 * to the default, as does anything `owns` rejects. */
export function cleanOutfit(value: unknown, owns: (id: string) => boolean = () => true): Outfit {
  const out = defaultOutfit();
  if (!value || typeof value !== 'object') return out;
  const raw = value as Record<string, unknown>;
  if (Number.isInteger(raw.tone) && TONES[raw.tone as number] !== undefined) out.tone = raw.tone as number;
  if (Number.isInteger(raw.dye) && DYES[raw.dye as number] !== undefined) out.dye = raw.dye as number;
  for (const slot of SLOTS) {
    const id = raw[slot];
    if (id === NONE && canBeBare(slot)) out[slot] = NONE;
    else if (typeof id === 'string' && itemOf(id)?.slot === slot && owns(id)) out[slot] = id;
  }
  const skins = raw.skins;
  if (skins && typeof skins === 'object') {
    for (const gun of WEAPON_IDS) {
      const id = (skins as Record<string, unknown>)[gun];
      if (typeof id === 'string' && itemOf(id)?.slot === 'skin' && owns(id)) out.skins[gun] = id;
    }
  }
  return out;
}

/** Every item an outfit wears, for ownership checks. */
export function worn(outfit: Outfit): string[] {
  return [...SLOTS.map(slot => outfit[slot]), ...Object.values(outfit.skins)].filter((id): id is string => !!id && id !== NONE);
}

export const isFree = (id: string): boolean => itemOf(id)?.source === 'free';

/** What the first version's three style options became. */
export function legacyItems(armor: string, headgear: string): string[] {
  return [headgear, armor, 'greaves', 'tactical'].filter(id => byId.has(id));
}
