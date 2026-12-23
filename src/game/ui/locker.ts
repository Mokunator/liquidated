import {
  canBeBare, CATALOG, DYES, itemOf, itemsIn, NONE, SLOT_NAME, SLOT_NAMES, TONES, type Item, type ItemSlot, type Outfit, type Slot,
} from '../cosmetics/catalog.ts';
import { FREE_PRIMARIES } from '../modes.ts';
import type { Account } from '../persistence/account.ts';
import { SECONDARY_IDS, WEAPON_IDS, type WeaponId } from '../types.ts';
import { WEAPONS } from '../weapons/weapons.ts';
import { el, icon, make, setText } from './dom.ts';
import { freshItems, itemTile, markSeen, rarityHex, setTile } from './itemTile.ts';
import type { LobbyScene } from './lobby.ts';
import type { Thumbnails } from './thumbs.ts';
import { weaponCard } from './weaponCard.ts';

type Tab = 'guns' | Slot;
const TABS: readonly Tab[] = ['guns', 'hair', 'hat', 'face', 'top', 'bottoms', 'shoes', 'back', 'gloves', 'effect'];
const TAB_NAMES: Partial<Record<Tab, string>> = { guns: 'Guns', hair: 'Body' };

export function swatches(root: HTMLElement, colors: readonly number[], names: string, pick: (i: number) => void, signal: AbortSignal): (on: number) => void {
  const nodes = colors.map((color, i) => {
    const node = make('button');
    node.type = 'button';
    node.style.setProperty('--sw', `#${color.toString(16).padStart(6, '0')}`);
    node.setAttribute('aria-label', `${names} ${i + 1}`);
    node.addEventListener('click', () => pick(i), { signal });
    return node;
  });
  root.append(...nodes);
  return on => nodes.forEach((node, i) => { node.classList.toggle('on', i === on); node.setAttribute('aria-pressed', String(i === on)); });
}

/** Everything you own, worn the moment it is clicked. */
export class LockerScreen {
  private readonly account: Account;
  private readonly lobby: LobbyScene;
  private readonly thumbs: Thumbnails;
  private readonly shop: () => void;
  private readonly changed: () => void;
  private readonly signal: AbortSignal;
  private readonly body = el('locker-body');
  private readonly card = el('locker-card');
  private readonly tabs = new Map<Tab, HTMLButtonElement>();
  private tab: Tab = 'guns';
  private gun: WeaponId;
  private saves = 0;

  constructor(account: Account, lobby: LobbyScene, thumbs: Thumbnails, actions: { shop: () => void; changed: () => void }, signal: AbortSignal) {
    this.account = account;
    this.lobby = lobby;
    this.thumbs = thumbs;
    this.shop = actions.shop;
    this.changed = actions.changed;
    this.signal = signal;
    this.gun = account.primary;
    for (const tab of TABS) {
      const node = make('button', '', TAB_NAMES[tab] ?? SLOT_NAMES[tab as Slot]);
      node.type = 'button';
      node.setAttribute('role', 'tab');
      node.addEventListener('click', () => this.show(tab), { signal });
      this.tabs.set(tab, node);
      el('locker-tabs').append(node);
    }
  }

  enter(): void {
    this.gun = this.account.primary;
    setText(el('locker-status'), '');
    this.show(this.tab);
  }

  leave(): void { markSeen(this.account); }

  private show(tab: Tab): void {
    this.tab = tab;
    const fresh = new Set(freshItems(this.account).map(id => itemOf(id)?.slot));
    for (const [id, node] of this.tabs) {
      node.classList.toggle('on', id === tab);
      node.classList.toggle('fresh', fresh.has(id === 'guns' ? 'skin' : id));
      node.setAttribute('aria-selected', String(id === tab));
    }
    this.tabs.get(tab)!.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    this.body.scrollTop = 0;
    if (tab === 'guns') this.guns();
    else this.items(tab);
  }

  private async wear(change: Partial<Outfit>): Promise<void> {
    const version = ++this.saves, status = el('locker-status');
    const saving = this.account.wear({ ...this.account.outfit, ...change });
    this.changed();
    setText(status, 'Saving…');
    try {
      await saving;
      if (version === this.saves) setText(status, 'Saved');
    } catch (err) {
      if (version === this.saves) setText(status, err instanceof TypeError ? 'Saved on this device' : err instanceof Error ? err.message : 'Not saved');
    }
  }

  // --- Clothes --------------------------------------------------------------

  private items(slot: Slot): void {
    const { account } = this, fresh = new Set(freshItems(account));
    this.lobby.dress(account.outfit, account.primary);
    this.lobby.focus(slot);
    if (slot === 'effect') this.lobby.play(account.outfit.effect);
    this.body.replaceChildren();
    if (slot === 'hair') {
      const row = (label: string, colors: readonly number[], key: 'tone' | 'dye') => {
        const box = make('div', 'swatches'), set = swatches(box, colors, label, i => {
          void this.wear({ [key]: i });
          set(i);
          this.lobby.dress(account.outfit, account.primary);
          if (key === 'dye') this.items('hair');
        }, this.signal);
        set(account.outfit[key]);
        this.body.append(make('div', 'field-label', label), box);
      };
      row('Skin tone', TONES, 'tone');
      row('Hair colour', DYES, 'dye');
      this.body.append(make('div', 'field-label', 'Hair'));
    }
    const grid = make('div', 'tile-grid'), owned = itemsIn(slot).filter(item => account.owns(item.id));
    const nodes: { id: string; node: HTMLElement; item?: Item }[] = [];
    const refresh = () => {
      const on = account.outfit[slot];
      for (const { id, node, item } of nodes) setTile(node, { on: id === on, worn: id === on, label: id === on ? 'Equipped' : item ? '' : '', fresh: fresh.has(id) });
      this.about(itemOf(on));
    };
    const choose = (id: string) => {
      fresh.delete(id);
      void this.wear({ [slot]: id });
      this.lobby.dress(account.outfit, account.primary);
      if (slot === 'effect') this.lobby.play(id);
      refresh();
    };
    if (canBeBare(slot)) {
      const none = make('button', 'tile bare');
      none.type = 'button';
      none.append(icon('i-x'), make('b', '', slot === 'hair' ? 'Bald' : 'Nothing'), make('small'));
      none.addEventListener('click', () => choose(NONE));
      nodes.push({ id: NONE, node: none });
      grid.append(none);
    }
    for (const item of owned) {
      const node = itemTile(item, this.thumbs, { label: '' }, () => choose(item.id), account.outfit.dye);
      nodes.push({ id: item.id, node, item });
      grid.append(node);
    }
    this.body.append(grid, this.more(slot));
    refresh();
  }

  /** How many are still out there, and where. */
  private more(slot: ItemSlot): HTMLElement {
    const rest = CATALOG.filter(i => i.slot === slot && !this.account.owns(i.id)), levels = rest.filter(i => i.source === 'level').length;
    const node = make('button', 'text-link more', !rest.length ? 'You have all of these.'
      : `${rest.length} more to get${levels ? `, ${levels} of them by levelling up` : ''}`);
    node.type = 'button';
    node.disabled = !rest.length;
    node.addEventListener('click', this.shop);
    return node;
  }

  private about(item: Item | undefined): void {
    const { card } = this;
    card.replaceChildren();
    card.classList.toggle('empty', !item);
    if (!item) return;
    card.style.setProperty('--rarity', rarityHex(item));
    card.append(make('small', 'tag', `${item.rarity} · ${SLOT_NAME[item.slot]}`), make('h3', '', item.name), make('p', 'blurb', item.blurb));
  }

  // --- Guns -----------------------------------------------------------------

  private guns(): void {
    const { account } = this;
    const list = make('div', 'gun-grid'), skins = make('div', 'tile-grid compact');
    const cards = WEAPON_IDS.map(id => {
      const node = weaponCard(id, true);
      node.append(make('em'));
      node.addEventListener('click', () => { this.gun = id; draw(); });
      list.append(node);
      return { id, node };
    });
    const label = make('div', 'field-label');
    const owned = itemsIn('skin').filter(item => account.owns(item.id)), fresh = new Set(freshItems(account));
    const paint = (skin?: string) => {
      const next = { ...account.outfit.skins };
      if (skin) { next[this.gun] = skin; fresh.delete(skin); } else delete next[this.gun];
      void this.wear({ skins: next });
      draw();
    };
    const stock = make('button', 'tile bare');
    stock.type = 'button';
    stock.append(icon('i-x'), make('b', '', 'Factory'), make('small'));
    stock.addEventListener('click', () => paint());
    skins.append(stock);
    const tiles = owned.map(item => ({ id: item.id as string | undefined, node: itemTile(item, this.thumbs, { label: '' }, () => paint(item.id)) }));
    skins.append(...tiles.map(t => t.node));
    tiles.unshift({ id: undefined, node: stock });
    const draw = () => {
      const skin = account.outfit.skins[this.gun];
      for (const { id, node } of cards) {
        node.classList.toggle('on', id === this.gun);
        node.setAttribute('aria-pressed', String(id === this.gun));
        node.querySelector('em')!.textContent = id === account.primary ? 'Primary' : id === account.secondary ? 'Sidearm' : '';
      }
      for (const { id, node } of tiles) setTile(node, { on: id === skin, worn: id === skin, label: id === skin ? 'On this gun' : '', fresh: !!id && fresh.has(id) });
      setText(label, `Skin for the ${WEAPONS[this.gun].name}`);
      this.lobby.focus('skin');
      this.lobby.inspect(this.gun, skin);
      this.stats(() => draw());
    };
    this.body.replaceChildren(list, label, skins, this.more('skin'));
    draw();
  }

  private stats(redraw: () => void): void {
    const { card, account, gun } = this, d = WEAPONS[gun], blade = gun === 'knife';
    card.replaceChildren();
    card.classList.remove('empty');
    card.style.setProperty('--rarity', '#efb50e');
    const rpm = Math.round(60 / d.fireInterval), kick = d.pattern.reduce((sum, p) => sum + Math.hypot(p.p, p.y), 0) / d.pattern.length;
    const control = Math.max(0, 100 - Math.round(380 * d.punchScale * kick / d.recoilRecovery));
    card.append(make('small', 'tag', blade ? 'Blade' : gun === 'rail' ? 'Power weapon' : d.slot === 1 ? 'Primary' : 'Sidearm'), make('h3', '', d.name),
      make('p', 'blurb', blade ? 'Always with you.' : `${d.magSize} rounds · ${d.automatic ? 'Automatic' : 'Semi-automatic'}`));
    const bars = make('div', 'stat-bars');
    const bar = (label: string, value: string, ratio: number) => {
      const row = make('div'), track = make('span', 'progress-track'), fill = make('i');
      fill.style.width = `${Math.min(100, ratio * 100)}%`;
      track.append(fill);
      row.append(label, make('b', '', value), track);
      bars.append(row);
    };
    bar('Damage', String(d.damage), d.damage / WEAPONS.rail.damage);
    bar('Fire rate', String(rpm), rpm / 900);
    if (!blade) bar('Control', `${control}%`, control / 100);
    bar('Mobility', String(d.maxSpeed), d.maxSpeed / WEAPONS.knife.maxSpeed);
    card.append(bars);
    const slot = FREE_PRIMARIES.includes(gun) ? 'primary' : SECONDARY_IDS.includes(gun) ? 'secondary' : null;
    if (!slot) { card.append(make('p', 'note', blade ? '' : 'Found in the crate on each map. Three rounds, one hit each.')); return; }
    const on = account[slot] === gun, button = make('button', 'cta', on ? 'In your loadout' : slot === 'primary' ? 'Carry this' : 'Carry as sidearm');
    button.type = 'button';
    button.disabled = on;
    button.addEventListener('click', () => {
      account[slot] = gun;
      account.saveLoadout();
      this.changed();
      redraw();
    });
    card.append(button);
  }
}
