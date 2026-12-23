import type { Group } from 'three';
import type { Arena } from './map.ts';
import { Art } from './materials.ts';
import { mirage } from './mirage.ts';
import { moon } from './moon.ts';
import { apex } from './apex.ts';
import { harbour } from './harbour.ts';
import { panorama } from './skyline.ts';
import { vault } from './vault.ts';
export { GROUND_DECAL_Y } from './materials.ts';

export function buildScenery(arena: Arena, anisotropy: number): Group {
  const art = new Art(anisotropy);
  art.root.name = arena.id;
  panorama(art.root, arena.id, anisotropy);
  if (arena.id === 'mirage') mirage(art, arena);
  else if (arena.id === 'harbour') harbour(art, arena);
  else if (arena.id === 'vault') vault(art, arena);
  else if (arena.id === 'moon') moon(art, arena);
  else apex(art, arena);
  return art.finish(arena);
}
