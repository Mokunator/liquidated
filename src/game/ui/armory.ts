import { unlockWaveFor } from '../engine/gauntlet.ts';
import type { Account } from '../persistence/account.ts';
import { WEAPON_IDS, type WeaponId } from '../types.ts';
import { WEAPONS } from '../weapons/weapons.ts';
import { credits } from './format.ts';
import type { LobbyScene } from './lobby.ts';

export function weaponCard(id: WeaponId, compact = false): HTMLButtonElement {
  const button = document.createElement('button');
  const image = new Image();
  image.loading = 'lazy';
  image.decoding = 'async';
  image.src = `/previews/${id}.png`;
  image.alt = '';
  image.draggable = false;
  const name = document.createElement('span');
  const full = WEAPONS[id].name;
  name.textContent = compact && id !== 'knife' && id !== 'rail' ? full.split(' ')[0]! : full;
  button.dataset.weapon = id;
  button.title = full;
  button.className = 'weapon-card';
  button.append(image, name);
  return button;
}

export class Armory {
  private readonly account: Account;
  private readonly lobby: LobbyScene;
  private readonly slots = new Map<WeaponId, HTMLButtonElement>();
  private readonly show = document.querySelector<HTMLButtonElement>('#showcase')!;
  private readonly bars = ['Damage', 'Fire rate', 'Recoil control', 'Mobility'].map(label => {
    const row = document.createElement('div');
    const value = document.createElement('b');
    const track = document.createElement('div');
    const fill = document.createElement('i');
    track.className = 'progress-track';
    track.append(fill);
    row.append(label, value, track);
    document.getElementById('stat-bars')!.append(row);
    return { value, fill };
  });
  private selected: WeaponId;

  constructor(account: Account, lobby: LobbyScene, onShow: () => void, signal: AbortSignal) {
    this.account = account;
    this.lobby = lobby;
    this.selected = account.showcase;
    const catalog = document.getElementById('catalog')!;
    for (const id of WEAPON_IDS) {
      const card = weaponCard(id, true);
      card.addEventListener('click', () => this.inspect(id), { signal });
      this.slots.set(id, card);
      catalog.append(card);
    }
    this.show.addEventListener('click', () => {
      const id = this.selected;
      account.showcase = id;
      if (WEAPONS[id].slot === 1) account.primary = id;
      if (WEAPONS[id].slot === 2) account.secondary = id;
      account.saveLoadout();
      onShow();
    }, { signal });
  }

  inspect(id = this.selected): void {
    this.selected = id;
    this.lobby.inspect(id);
    for (const [key, button] of this.slots) {
      button.classList.toggle('on', key === id);
      button.setAttribute('aria-pressed', String(key === id));
    }
    const d = WEAPONS[id], blade = id === 'knife';
    document.getElementById('gun-class')!.textContent = blade ? 'Slot 3 · Melee' :
      `Slot ${d.slot} · ${d.slot === 1 ? 'Primary' : 'Sidearm'}`;
    document.getElementById('gun-title')!.textContent = d.name;
    document.getElementById('gun-data')!.textContent = blade ? 'Melee · Close quarters' :
      `${d.magSize} rounds  /  ${d.automatic ? 'Auto' : 'Semi'}`;
    const rpm = Math.round(60 / d.fireInterval);
    const kick = d.pattern.reduce((sum, p) => sum + Math.hypot(p.p, p.y), 0) / d.pattern.length;
    const control = Math.max(0, 100 - Math.round(380 * d.punchScale * kick / d.recoilRecovery));
    this.setStat(0, String(d.damage), d.damage / WEAPONS.rail.damage);
    this.setStat(1, `${rpm} ${blade ? '/ min' : 'RPM'}`, rpm / 900);
    this.setStat(2, blade ? '—' : `${control}%`, blade ? 0 : control / 100);
    this.setStat(3, `${d.maxSpeed} u/s`, d.maxSpeed / WEAPONS.knife.maxSpeed);
    const wave = unlockWaveFor(id);
    document.getElementById('gun-note')!.textContent = wave
      ? `Free in Team Deathmatch. Gauntlet: ${credits(d.price)} or clear wave ${wave}.`
      : 'Available free on every deployment.';
    const equipped = blade || id === this.account.primary || id === this.account.secondary;
    this.show.textContent = equipped ? 'View on agent' : 'Equip for PvP';
    this.revealSelection();
  }

  revealSelection(): void {
    this.slots.get(this.selected)!.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  private setStat(index: number, text: string, ratio: number): void {
    const bar = this.bars[index]!;
    bar.value.textContent = text;
    bar.fill.style.width = `${Math.min(100, ratio * 100)}%`;
  }
}
