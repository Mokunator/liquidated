import type { Group } from 'three';
import type { Arena } from './map.ts';
import { Art } from './materials.ts';
import { mirage } from './mirage.ts';
import { apex } from './apex.ts';
import { panorama } from './skyline.ts';
export { GROUND_DECAL_Y } from './materials.ts';

export function buildScenery(arena: Arena, anisotropy: number): Group {
  const art = new Art(anisotropy);
  art.root.name = arena.id;
  panorama(art.root, arena.id, anisotropy);
  if (arena.id === 'mirage') mirage(art, arena);
  else apex(art, arena);
  return art.finish(arena);
}
