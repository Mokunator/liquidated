import type { Player } from '../entities/player.ts';
import { FIREARMS } from '../types.ts';
import { canAfford } from '../weapons/economy.ts';
import { WEAPONS } from '../weapons/weapons.ts';
import { weaponCard } from './weaponCard.ts';
import { credits } from './format.ts';

/** In-run credits only. A successful selection goes straight back to combat. */
export class QuickBuy {
  private readonly root = document.getElementById('buy-menu')!;
  private readonly balance = document.getElementById('buy-credits')!;
  private readonly status = document.getElementById('buy-status')!;
  private readonly player: Player;
  private readonly equip: () => void;
  private readonly cards: { button: HTMLButtonElement; price: HTMLElement }[] = [];
  open = false;

  constructor(player: Player, equip: () => void, signal: AbortSignal) {
    this.player = player;
    this.equip = equip;
    const grid = document.getElementById('buy-grid')!;
    FIREARMS.forEach((id, index) => {
      const button = weaponCard(id);
      const key = document.createElement('kbd'), price = document.createElement('b');
      key.textContent = String(index + 1);
      button.append(key, price);
      button.addEventListener('click', () => this.select(index), { signal });
      this.cards.push({ button, price });
      grid.append(button);
    });
  }

  show(): void {
    this.open = true;
    this.root.classList.remove('hidden');
    const p = this.player;
    this.balance.textContent = credits(p.cash);
    this.status.textContent = 'Paused · Credits and weapons reset each run.';
    FIREARMS.forEach((id, i) => {
      const { button, price } = this.cards[i]!;
      const active = p.weapon === id;
      button.disabled = active || (!p.owned[id] && !canAfford(p.cash, id));
      button.classList.toggle('on', active);
      price.textContent = active ? 'Equipped' : p.owned[id] ? 'Equip' : credits(WEAPONS[id].price);
    });
    document.getElementById('buy-close')!.focus({ preventScroll: true });
  }

  hide(): void {
    this.open = false;
    this.root.classList.add('hidden');
  }

  select(index: number): void {
    const id = FIREARMS[index];
    if (!this.open || !id) return;
    if (this.player.buyWeapon(id)) this.equip();
    else this.status.textContent = this.player.weapon === id ? 'Already equipped.' : 'Not enough credits.';
  }
}
