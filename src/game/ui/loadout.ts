import { FREE_PRIMARIES } from '../modes.ts';
import { SECONDARY_IDS, type WeaponId } from '../types.ts';
import { weaponCard } from './weaponCard.ts';
import { make } from './dom.ts';

export const LOADOUT_GUNS: readonly WeaponId[] = [...FREE_PRIMARIES, ...SECONDARY_IDS];

/** The same row of guns on the death card and in the match menu. Number keys follow its order. */
export class LoadoutPicker {
  private readonly buttons: { id: WeaponId; node: HTMLButtonElement }[] = [];

  constructor(pick: (id: WeaponId) => void, signal: AbortSignal) {
    for (const root of document.querySelectorAll<HTMLElement>('[data-loadout]')) {
      LOADOUT_GUNS.forEach((id, i) => {
        const node = weaponCard(id, true), key = make('kbd', 'desktop-only', String(i + 1));
        node.prepend(key);
        node.addEventListener('click', () => pick(id), { signal });
        this.buttons.push({ id, node });
        root.append(node);
      });
    }
  }

  show(primary: WeaponId, secondary: WeaponId): void {
    for (const { id, node } of this.buttons) {
      const on = id === primary || id === secondary;
      node.classList.toggle('on', on);
      node.setAttribute('aria-pressed', String(on));
    }
  }
}
