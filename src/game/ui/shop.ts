import {
  BUNDLES, bundlePrice, CATALOG, dayNumber, featured, itemOf, NONE, PAYMENTS_OPEN, priceOf, RARITIES, SLOT_NAME, SLOT_NAMES,
  type Bundle, type Item, type ItemSlot, type Outfit, type Slot,
} from '../cosmetics/catalog.ts';
import type { Account } from '../persistence/account.ts';
import { count, el, icon, make, setText } from './dom.ts';
import { itemTile, price, rarityHex, setTile, type TileState } from './itemTile.ts';
import type { LobbyScene } from './lobby.ts';
import type { Thumbnails } from './thumbs.ts';

const CATEGORIES: readonly ItemSlot[] = ['skin', 'hat', 'face', 'top', 'bottoms', 'shoes', 'back', 'gloves', 'effect'];
type Tab = 'featured' | ItemSlot;

/** Browse, try on, and go as far as the till. Trying on costs nothing and
 * changes nothing: the look only leaves this screen through Equip. */
export class ShopScreen {
  private readonly account: Account;
  private readonly lobby: LobbyScene;
  private readonly thumbs: Thumbnails;
  private readonly open: (screen: 'locker') => void;
  private readonly changed: () => void;
  private readonly body = el('shop-body');
  private readonly card = el('shop-card');
  private readonly tabs = new Map<Tab, HTMLButtonElement>();
  private readonly tiles: { item: Item; node: HTMLElement }[] = [];
  private tab: Tab = 'featured';
  private look: Outfit;
  private item: Item | null = null;
  private bundle: Bundle | null = null;
  private wide = false;
  private order: { item: string } | { bundle: string } | null = null;

  constructor(account: Account, lobby: LobbyScene, thumbs: Thumbnails, actions: { open: (screen: 'locker') => void; changed: () => void }, signal: AbortSignal) {
    this.account = account;
    this.lobby = lobby;
    this.thumbs = thumbs;
    this.open = actions.open;
    this.changed = actions.changed;
    this.look = structuredClone(account.outfit);
    const row = el('shop-tabs');
    for (const tab of ['featured', ...CATEGORIES] as const) {
      const node = make('button', '', tab === 'featured' ? 'Featured' : SLOT_NAMES[tab]);
      node.type = 'button';
      node.setAttribute('role', 'tab');
      node.addEventListener('click', () => this.show(tab), { signal });
      this.tabs.set(tab, node);
      row.append(node);
    }
    el('checkout-close').addEventListener('click', () => this.closeCheckout(), { signal });
    el('checkout').addEventListener('click', e => { if (e.target === e.currentTarget) this.closeCheckout(); }, { signal });
    el('checkout-pay').addEventListener('click', () => void this.pay(), { signal });
  }

  enter(): void {
    this.look = structuredClone(this.account.outfit);
    this.item = this.bundle = null;
    this.show(this.tab);
    const [first] = featured(dayNumber());
    if (this.tab === 'featured' && first) this.pick(first);
    else this.preview();
  }

  private show(tab: Tab): void {
    this.tab = tab;
    for (const [id, node] of this.tabs) {
      node.classList.toggle('on', id === tab);
      node.setAttribute('aria-selected', String(id === tab));
    }
    this.tabs.get(tab)!.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    this.tiles.length = 0;
    this.body.scrollTop = 0;
    if (tab === 'featured') this.window();
    else {
      const items = CATALOG.filter(i => i.slot === tab && i.source !== 'free')
        .sort((a, b) => Number(a.source === 'level') - Number(b.source === 'level') || RARITIES.indexOf(b.rarity) - RARITIES.indexOf(a.rarity) || a.level - b.level);
      const grid = make('div', 'tile-grid');
      grid.append(...items.map(item => this.tile(item)));
      this.body.replaceChildren(grid);
    }
    this.clock();
  }

  /** The front of the shop: four picks a day, then the bundles. */
  private window(): void {
    const today = make('div', 'tile-grid featured');
    today.append(...featured(dayNumber()).map(item => this.tile(item)));
    const sets = BUNDLES.map(bundle => {
      const node = make('button', 'bundle'), strip = make('span', 'bundle-items'), text = make('span', 'bundle-text');
      node.type = 'button';
      node.dataset.bundle = bundle.id;
      for (const id of bundle.items) {
        const picture = make('canvas'), item = itemOf(id)!;
        picture.style.setProperty('--rarity', rarityHex(item));
        this.thumbs.paint(picture, item);
        strip.append(picture);
      }
      const due = this.due(bundle);
      text.append(make('b', '', bundle.name), make('small', '', bundle.blurb));
      node.append(strip, text, due.items.length ? price(due.price) : make('em', '', 'Owned'));
      node.addEventListener('click', () => this.pickBundle(bundle));
      return node;
    });
    const list = make('div', 'bundles');
    list.append(...sets);
    this.body.replaceChildren(today, make('h3', '', 'Bundles'), list);
  }

  /** What is left to pay for in a bundle. The discount is for taking all of it. */
  private due(bundle: Bundle): { items: Item[]; price: number } {
    const items = bundle.items.filter(id => !this.account.owns(id)).map(id => itemOf(id)!);
    return { items, price: items.length === bundle.items.length ? bundlePrice(bundle) : items.reduce((sum, i) => sum + priceOf(i), 0) };
  }

  private tile(item: Item): HTMLElement {
    const node = itemTile(item, this.thumbs, this.state(item), () => this.pick(item), this.look.dye);
    this.tiles.push({ item, node });
    return node;
  }

  private wearing(item: Item): boolean {
    return item.slot === 'skin' ? Object.values(this.account.outfit.skins).includes(item.id) : this.account.outfit[item.slot] === item.id;
  }

  private state(item: Item): TileState {
    const owned = this.account.owns(item.id), worn = this.wearing(item);
    return {
      on: this.item === item, worn, locked: !owned && item.source === 'level',
      label: worn ? 'Equipped' : owned ? 'Owned' : item.source === 'level' ? `Level ${item.level}` : count(priceOf(item)),
      price: !owned && item.source === 'shop',
    };
  }

  private put(item: Item): void {
    if (item.slot === 'skin') this.look.skins[this.account.primary] = item.id;
    else this.look[item.slot as Slot] = item.id;
    // A full helmet would hide the mask underneath, and the other way round.
    if (item.slot === 'face' && itemOf(this.look.hat) && ['helmet', 'hood', 'cyber'].includes(this.look.hat)) this.look.hat = NONE;
  }

  private pick(item: Item): void {
    this.bundle = null;
    this.item = item;
    this.wide = false;
    this.put(item);
    this.preview();
  }

  private pickBundle(bundle: Bundle): void {
    this.item = null;
    this.bundle = bundle;
    this.wide = true;
    for (const id of bundle.items) this.put(itemOf(id)!);
    this.preview();
  }

  private preview(): void {
    const { item, lobby, look } = this, slot = this.wide ? null : item?.slot ?? null;
    lobby.dress(look, this.account.primary);
    lobby.focus(slot);
    if (slot === 'skin') lobby.inspect(this.account.primary, item!.id);
    if (slot === 'effect') lobby.play(item!.id);
    for (const t of this.tiles) setTile(t.node, this.state(t.item));
    for (const node of this.body.querySelectorAll<HTMLElement>('.bundle')) node.classList.toggle('on', node.dataset.bundle === this.bundle?.id);
    this.details();
  }

  private details(): void {
    const { item, bundle, card, account } = this;
    card.replaceChildren();
    card.classList.toggle('empty', !item && !bundle);
    if (bundle) {
      const due = this.due(bundle), list = make('ul', 'card-list');
      for (const id of bundle.items) {
        const it = itemOf(id)!, li = make('li');
        li.style.setProperty('--rarity', rarityHex(it));
        li.append(make('span', '', it.name), make('small', '', account.owns(id) ? 'Owned' : ''));
        list.append(li);
      }
      card.append(make('small', 'tag', 'Bundle'), make('h3', '', bundle.name), make('p', 'blurb', bundle.blurb), list);
      if (due.items.length) card.append(this.buyButton(due.price, () => this.checkout({ bundle: bundle.id }, due.items, due.price)));
    } else if (item) {
      card.style.setProperty('--rarity', rarityHex(item));
      card.append(make('small', 'tag', `${item.rarity} · ${SLOT_NAME[item.slot]}`), make('h3', '', item.name), make('p', 'blurb', item.blurb));
      if (account.owns(item.id)) {
        const on = this.wearing(item), button = make('button', 'cta', on ? 'Equipped' : item.slot === 'skin' ? 'Choose a gun' : 'Equip');
        button.type = 'button';
        button.disabled = on;
        button.addEventListener('click', () => void this.equip(item));
        card.append(button);
      } else if (item.source === 'level') {
        card.append(make('p', 'card-lock', `Free at level ${item.level}. You are level ${account.profile?.stats.level ?? 1}.`));
      } else card.append(this.buyButton(priceOf(item), () => this.checkout({ item: item.id }, [item], priceOf(item))));
    } else return;
    const row = make('div', 'card-actions');
    const button = (label: string, symbol: string, run: () => void) => {
      const node = make('button', 'outline');
      node.type = 'button';
      node.append(icon(symbol), label);
      node.addEventListener('click', run);
      row.append(node);
    };
    if (!bundle) button(this.wide ? 'Close up' : 'Full look', 'i-agent', () => { this.wide = !this.wide; this.preview(); });
    button('Take it all off', 'i-reset', () => {
      this.look = structuredClone(this.account.outfit);
      this.item = this.bundle = null;
      this.preview();
    });
    card.append(row);
  }

  private buyButton(amount: number, run: () => void): HTMLElement {
    const node = make('button', 'cta buy');
    node.type = 'button';
    node.append(make('span', '', 'Buy'), price(amount));
    node.addEventListener('click', run);
    return node;
  }

  private async equip(item: Item): Promise<void> {
    if (item.slot === 'skin') return this.open('locker');
    const outfit = { ...this.account.outfit, [item.slot]: item.id };
    try { await this.account.wear(outfit); } catch { /* Kept on this device, and sent again with the next change. */ }
    this.changed();
    this.preview();
  }

  // --- Checkout -------------------------------------------------------------

  private checkout(order: { item: string } | { bundle: string }, items: Item[], total: number): void {
    this.order = order;
    setText(el('checkout-title'), 'item' in order ? items[0]!.name : BUNDLES.find(b => b.id === order.bundle)!.name);
    el('checkout-items').replaceChildren(...items.map(item => {
      const picture = make('canvas');
      picture.style.setProperty('--rarity', rarityHex(item));
      picture.title = item.name;
      this.thumbs.paint(picture, item);
      return picture;
    }));
    const lines = el('checkout-lines'), full = items.reduce((sum, i) => sum + priceOf(i), 0);
    lines.replaceChildren();
    const line = (label: string, amount: number, strong = false) => {
      const dd = make('dd', strong ? 'total' : '');
      dd.append(price(Math.abs(amount)));
      if (amount < 0) dd.prepend('−');
      lines.append(make('dt', strong ? 'total' : '', label), dd);
    };
    if (items.length > 1) for (const item of items) line(item.name, priceOf(item));
    if (total < full) line('Bundle discount', total - full);
    line('Total in $LIQD', total, true);
    const pay = el<HTMLButtonElement>('checkout-pay');
    pay.disabled = !PAYMENTS_OPEN;
    pay.textContent = PAYMENTS_OPEN ? 'Pay with $LIQD' : 'Coming soon';
    setText(el('checkout-note'), PAYMENTS_OPEN ? '' : 'Payments aren’t open yet. You can try on everything in the shop until then.');
    el('checkout').classList.remove('hidden');
    el('checkout-close').focus({ preventScroll: true });
  }

  private closeCheckout(): void {
    el('checkout').classList.add('hidden');
    this.order = null;
  }

  private async pay(): Promise<void> {
    const { order } = this, note = el('checkout-note'), button = el<HTMLButtonElement>('checkout-pay');
    if (!order) return;
    button.disabled = true;
    setText(note, 'One moment…');
    try {
      await this.account.buy(order);
      this.closeCheckout();
      this.changed();
      this.show(this.tab);
      this.preview();
    } catch (err) {
      setText(note, err instanceof Error ? err.message : 'That didn’t go through. Nothing was charged.');
      button.disabled = false;
    }
  }

  get checkingOut(): boolean { return !!this.order; }
  cancel(): void { this.closeCheckout(); }

  clock(): void {
    const left = (dayNumber() + 1) * 86_400_000 - Date.now(), h = Math.floor(left / 3_600_000), m = Math.floor(left / 60_000) % 60;
    setText(el('shop-reset'), this.tab === 'featured' ? `Prices in $LIQD · New picks in ${h}h ${m}m` : 'Prices in $LIQD · Click to try on');
  }
}
