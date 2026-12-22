import { MAP_HALF, MAP_WALL } from '../constants.ts';
import type { Brush, BrushKind, TeamId, Waypoint } from '../types.ts';
import { navigation } from './navigation.ts';
export { findPath, nearestWaypoint } from './navigation.ts';

export const ARENAS = { mirage: 'Mirage Plaza', apex: 'Apex Rooftop' } as const;
export type ArenaId = keyof typeof ARENAS;
export type Piece = 'floor' | 'perimeter' | 'building' | 'pier' | 'vault' | 'ceiling' | 'stall' | 'awning'
  | 'crate' | 'container' | 'terrace' | 'stairs' | 'bridge' | 'beam' | 'roof' | 'hvac' | 'server' | 'barrier';
export interface Solid extends Brush {
  piece: Piece;
  color: number;
}
export interface Arena {
  id: ArenaId;
  brushes: Solid[];
  spawns: readonly Waypoint[];
  nav: ReturnType<typeof navigation>;
}

// All team starts have standing clearance on both maps. The old west Crimson
// start overlapped the back building in Mirage.
export const EMERALD_SPAWNS = points([0, -510], [-132, -454], [132, -454], [412, -505], [-390, -485]);
export const CRIMSON_SPAWNS = points([0, 510], [-132, 454], [132, 454], [-412, 505], [332, 470]);
export const PLAYER_SPAWN = EMERALD_SPAWNS[0]!;

export function teamSpawns(team: TeamId): Waypoint[] {
  return team === 'emerald' ? EMERALD_SPAWNS : CRIMSON_SPAWNS;
}

function points(...spots: [number, number, number?][]): Waypoint[] {
  return spots.map(([x, z, y = 0]) => ({ x, y, z }));
}

export const ENEMY_SPAWNS = points(
  [0, 350], [407, 118, 72], [-403, 198], [120, 444], [-187, 300],
  [0, 542], [-515, 528], [558, 468], [266, 80], [-254, 44], [-72, 68], [515, 302, 72],
  [205, -481], [-478, -508], [88, -489], [498, -298], [-405, -124], [-70, -244],
);
const SKY_SPAWNS = points(
  [0, 298], [-435, 80, 64], [432, 124, 64], [145, 502], [-157, 521],
  [-310, 430], [310, 430], [0, 543], [526, 456], [-526, 456], [-265, -30], [254, 24],
  [124, -510], [-433, -492], [-100, -510], [432, -432], [-432, -94, 64], [432, -71, 64],
);

// Collision, sound, artwork, and navigation all consume these same dimensions.
// Bounds are in 40 units/m; +Z leads from deployment through the center lane.
export function buildBrushes(id: ArenaId = 'mirage'): Solid[] {
  const out: Solid[] = [];
  const add = (piece: Piece, kind: BrushKind, x: number, z: number, w: number, d: number, h: number, y = 0, color = 0) =>
    out.push({ piece, kind, minx: x - w / 2, maxx: x + w / 2, minz: z - d / 2, maxz: z + d / 2, miny: y, maxy: y + h, color });
  const stairs = (x: number, z: number, width: number, sign: number, rise: number) => {
    for (let i = 0; i < 8; i++) add('stairs', 'ramp', x, z + sign * (i + 0.5) * 22, width, 22, (i + 1) * rise);
  };
  const roof = id === 'apex';
  const wall = MAP_HALF - MAP_WALL / 2;
  add('floor', 'floor', 0, 0, MAP_HALF * 2, MAP_HALF * 2, 24, -24);
  for (const s of [-1, 1]) {
    add('perimeter', 'wall', 0, s * wall, MAP_HALF * 2, MAP_WALL, roof ? 42 : 104);
    add('perimeter', 'wall', s * wall, 0, MAP_WALL, (MAP_HALF - MAP_WALL) * 2, roof ? 42 : 126);
  }
  if (!roof) {
    // A: two approaches to the high ground, with an open crossfire onto mid.
    add('terrace', 'siteA', 459, 147, 314, 406, 72);
    stairs(420, -232, 154, 1, 9);
    stairs(432, 526, 155, -1, 9);
    add('building', 'wall', 234, -219, 154, 136, 209, 0, 0xce7951);
    add('building', 'wall', 562, -130, 108, 148, 262, 0, 0xe8bf92);
    add('building', 'wall', 616, 570, 102, 92, 229, 0, 0xde946b);
    add('crate', 'crate', 336, 21, 62, 54, 48, 72);
    add('crate', 'crate', 540, 62, 52, 52, 46, 72);
    add('container', 'metal', 430, 239, 157, 73, 82, 72, 0x30747f);
    // Mid: under a deep segmented gate between tall merchant houses.
    add('building', 'wall', 168, 212, 158, 124, 252, 0, 0xe4b383);
    add('building', 'wall', -169, 213, 160, 126, 213, 0, 0xcd8358);
    add('vault', 'trim', 0, 194, 178, 88, 46, 174);
    add('building', 'wall', -165, 565, 214, 102, 210, 0, 0xce8964);
    add('building', 'wall', 248, 553, 141, 126, 171, 0, 0xf6d6a8);
    for (const s of [-1, 1]) {
      add('stall', 'crate', s * 148, -35, 107, 68, 48, 0, s > 0 ? 0xb43934 : 0x197878);
      add('awning', 'trim', s * 148, -35, 125, 96, 8, 126);
      add('crate', 'crate', s * 122, -329, 55, 56, 46);
    }
    add('crate', 'crate', -291, -337, 51, 54, 46);
    add('crate', 'crate', -288, -333, 46, 48, 44, 46);
    add('crate', 'crate', 182, 355, 62, 60, 54);
    add('crate', 'crate', 240, 355, 52, 54, 49);
    add('crate', 'crate', 184, 355, 51, 48, 44, 54);
    // B: a continuous shady colonnade, open to mid in three places.
    add('building', 'wall', -229, -218, 136, 130, 186, 0, 0xf3c584);
    add('building', 'wall', -555, 12, 122, 590, 236, 0, 0xe6b07d);
    add('ceiling', 'trim', -396, 10, 196, 538, 23, 193);
    for (const z of [-237, -74, 88, 250]) {
      add('pier', 'siteB', -305, z, 32, 32, 193);
      add('pier', 'siteB', -478, z, 32, 32, 193);
      add('vault', 'trim', -391.5, z, 141, 32, 29, 164);
    }
    add('crate', 'crate', -344, 7, 52, 55, 51);
    add('container', 'metal', -316, 426, 161, 71, 84, 0, 0xa44b38);
    add('crate', 'crate', -530, -388, 67, 61, 61);
  } else {
    // Two covered elevated bridges with a clear ground route outboard.
    for (const s of [-1, 1]) {
      const x = 432 * s;
      add('bridge', 'siteA', x, 0, 151, 400, 64);
      stairs(x, -376, 151, 1, 8);
      stairs(x, 376, 151, -1, 8);
      add('roof', 'metal', x, 0, 196, 434, 19, 201);
      for (const z of [-180, 0, 180]) {
        for (const dx of [-68, 68]) add('beam', 'metal', x + dx, z, 13, 16, 137, 64);
      }
      add('hvac', 'metal', s * 256, -247 * s, 132, 128, 104, 0, 0xe3e8e8);
      add('server', 'metal', s * 259, 262 * s, 116, 100, 134, 0, 0x263c52);
      add('server', 'metal', s * 274, -524 * s, 154, 87, 160, 0, 0x294259);
      add('barrier', 'metal', s * 103, -346 * s, 100, 46, 46, 0, 0xf2bd49);
      add('barrier', 'metal', -s * 117, -245 * s, 74, 47, 49, 0, 0xe0e5e9);
      add('barrier', 'metal', s * 561, -72 * s, 44, 90, 52, 0, 0xc3d8e3);
    }
  }
  for (const solid of out) {
    const deck = roof && (solid.piece === 'bridge' || solid.piece === 'stairs');
    solid.surface = solid.kind === 'metal' || deck ? 'metal' : solid.kind === 'crate' ? 'wood' : 'stone';
  }
  return out;
}

export function buildWaypoints(brushes: readonly Brush[] = buildBrushes()) {
  return navigation(brushes);
}

export function createArena(id: ArenaId): Arena {
  const brushes = buildBrushes(id);
  let nav: Arena['nav'] | undefined;
  return {
    id, brushes, spawns: id === 'apex' ? SKY_SPAWNS : ENEMY_SPAWNS,
    // Public rooms never run pathfinding. Build it only on the first solo deployment.
    get nav() { return nav ??= buildWaypoints(brushes); },
  };
}
