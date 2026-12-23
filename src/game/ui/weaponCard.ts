import type { WeaponId } from '../types.ts';
import { WEAPONS } from '../weapons/weapons.ts';

export const gunImage = (id: WeaponId): string => `/previews/${id}.webp`;

export function weaponCard(id: WeaponId, compact = false): HTMLButtonElement {
  const button = document.createElement('button');
  const image = new Image();
  image.loading = 'lazy';
  image.decoding = 'async';
  image.src = gunImage(id);
  image.alt = '';
  image.draggable = false;
  const name = document.createElement('span');
  const full = WEAPONS[id].name;
  name.textContent = compact && id !== 'knife' && id !== 'rail' ? full.split(' ')[0]! : full;
  button.type = 'button';
  button.dataset.weapon = id;
  button.title = full;
  button.className = 'weapon-card';
  button.append(image, name);
  return button;
}
