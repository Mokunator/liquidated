import { RARITY_COLORS, type Item } from '../cosmetics/catalog.ts';
import type { Account } from '../persistence/account.ts';
import { count, make } from './dom.ts';
import type { Thumbnails } from './thumbs.ts';

export const rarityHex = (item: Item): string => `#${RARITY_COLORS[item.rarity].toString(16).padStart(6, '0')}`;

export interface TileState {
  label: string;
  /** The label is a price. */
  price?: boolean;
  on?: boolean;
  worn?: boolean;
  locked?: boolean;
  fresh?: boolean;
}

export function price(amount: number): HTMLElement {
  const node = make('span', 'price');
  node.append(make('i', 'coin'), count(amount));
  return node;
}

/** A picture, a name and one line of state. Every list of items is made of these. */
export function itemTile(item: Item, thumbs: Thumbnails, state: TileState, pick: () => void, dye = 1): HTMLButtonElement {
  const node = make('button', 'tile'), picture = make('canvas');
  node.type = 'button';
  node.dataset.item = item.id;
  node.style.setProperty('--rarity', rarityHex(item));
  node.title = item.name;
  node.append(picture, make('b', '', item.name), make('small'));
  setTile(node, state);
  thumbs.paint(picture, item, dye);
  node.addEventListener('click', pick);
  return node;
}

export function setTile(node: HTMLElement, state: TileState): void {
  node.classList.toggle('on', !!state.on);
  node.classList.toggle('worn', !!state.worn);
  node.classList.toggle('locked', !!state.locked);
  node.classList.toggle('fresh', !!state.fresh);
  node.setAttribute('aria-pressed', String(!!state.on));
  const small = node.querySelector('small')!;
  small.replaceChildren(...(state.price ? [make('i', 'coin')] : []), state.label);
}

const SEEN = 'liquidated.seen';
function seen(): Set<string> {
  try { return new Set(JSON.parse(localStorage.getItem(SEEN) ?? '[]') as string[]); }
  catch { return new Set(); }
}
/** Earned, but not yet looked at in the Locker. */
export function freshItems(account: Account): string[] {
  const known = seen();
  return account.profile?.items.filter(id => !known.has(id)) ?? [];
}
export function markSeen(account: Account): void {
  try { localStorage.setItem(SEEN, JSON.stringify(account.profile?.items ?? [])); }
  catch { /* They stay marked as new. */ }
}
