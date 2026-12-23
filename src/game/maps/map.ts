import { MAP_HALF } from '../constants.ts';
import type { Brush, BrushKind, TeamId, Waypoint, World } from '../types.ts';
import { ARENAS, type ArenaId } from './arenas.ts';
import { harbour, moon, pad, Plan, points, powers, vault } from './layouts.ts';
import { navigation, type NavGraph } from './navigation.ts';
export { findPath, nearestWaypoint } from './navigation.ts';

export { ARENAS, type ArenaId };
export const ARENA_IDS = Object.keys(ARENAS) as ArenaId[];
/** The solo modes run their own bots, built around these two layouts. */
export const SOLO_ARENAS = ['mirage', 'apex'] as const satisfies readonly ArenaId[];

export type Piece = 'floor' | 'perimeter' | 'clip' | 'building' | 'pier' | 'vault' | 'ceiling' | 'stall' | 'awning'
  | 'crate' | 'container' | 'terrace' | 'stairs' | 'bridge' | 'beam' | 'roof' | 'hvac' | 'server' | 'barrier'
  | 'hull' | 'bulwark' | 'bridgehouse' | 'hatch' | 'shed' | 'lintel' | 'shedroof' | 'mezzanine' | 'perch' | 'girder' | 'leg' | 'post'
  | 'railing' | 'rack' | 'office' | 'truck'
  | 'dais' | 'boxes' | 'gold' | 'pillar' | 'balcony' | 'door' | 'cash'
  | 'reactor' | 'core' | 'dome' | 'module' | 'tube' | 'tuberoof' | 'solar' | 'boulder' | 'rover' | 'landing';
export interface Solid extends Brush {
  piece: Piece;
  color: number;
}

export const POWER_KINDS = ['health', 'armor', 'speed', 'double', 'rail'] as const;
export type PowerKind = typeof POWER_KINDS[number];
export interface PowerSpot extends Waypoint { kind: PowerKind }
/** Seconds until a power-up is back after somebody takes it. */
export const POWER_RETURN: Record<PowerKind, number> = { health: 20, armor: 25, speed: 30, double: 45, rail: 45 };

/** What a layout provides. Sizes, gravity and spawns all belong to the map. */
export interface MapPlan {
  solids: Solid[];
  half: number;
  gravity: number;
  /** A comfortable number of fighters. Bots fill a public room up to it. */
  crowd: number;
  pads: JumpPads;
  emerald: Waypoint[];
  crimson: Waypoint[];
  /** Scattered starts for modes without teams. */
  solo: Waypoint[];
  powers: PowerSpot[];
}
type JumpPads = World['pads'];
export interface ArenaMap extends World, Omit<MapPlan, 'solids' | 'half' | 'gravity' | 'pads'> {
  readonly id: ArenaId;
  readonly brushes: readonly Solid[];
}
export interface Arena extends ArenaMap {
  spawns: readonly Waypoint[];
  nav: NavGraph;
}

// All team starts have standing clearance on both maps. The old west Crimson
// start overlapped the back building in Mirage.
const EMERALD_SPAWNS = points([0, -510], [-132, -454], [132, -454], [412, -505], [-390, -485], [-255, -500]);
const CRIMSON_SPAWNS = points([0, 510], [-132, 454], [132, 454], [-412, 505], [332, 470], [60, 560]);
export const PLAYER_SPAWN = EMERALD_SPAWNS[0]!;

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

// Bounds are in 40 units/m; +Z leads from deployment through the center lane.
function mirage(): MapPlan {
  const plan = new Plan();
  plan.shell(MAP_HALF, 104, 126);
  const add = (piece: Piece, kind: BrushKind, x: number, z: number, w: number, d: number, h: number, y = 0, color = 0) =>
    plan.add(piece, kind, x, z, w, d, h, y, color);
  const stairs = (x: number, z: number, width: number, sign: number, rise: number) =>
    plan.stairs('z', x, z, width, sign, rise, 8, 22);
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
  add('ceiling', 'trim', -396, 10, 196, 538, 23, 193).deck = true;
  for (const z of [-237, -74, 88, 250]) {
    add('pier', 'siteB', -305, z, 32, 32, 193);
    add('pier', 'siteB', -478, z, 32, 32, 193);
    add('vault', 'trim', -391.5, z, 141, 32, 29, 164);
  }
  add('crate', 'crate', -344, 7, 52, 55, 51);
  add('container', 'metal', -316, 426, 161, 71, 84, 0, 0xa44b38);
  add('crate', 'crate', -530, -388, 67, 61, 61);
  return {
    solids: plan.solids, half: MAP_HALF, gravity: 1, crowd: 8,
    pads: [pad(230, 78, 0, 400, 118, 72, 170), pad(-215, 62, 0, -392, 62, 216, 340, 1, 22)],
    emerald: EMERALD_SPAWNS, crimson: CRIMSON_SPAWNS,
    solo: [...EMERALD_SPAWNS.slice(0, 5), ...CRIMSON_SPAWNS.slice(0, 5), ...points([515, 302, 72], [-403, 198], [498, -298], [-405, -124])],
    powers: powers(['rail', -392, -60, 216], ['double', 0, 17], ['armor', 470, 104, 72], ['speed', 250, -98],
      ['health', -440, -330], ['health', -450, 345]),
  };
}

function apex(): MapPlan {
  const plan = new Plan();
  plan.shell(MAP_HALF, 42);
  const add = (piece: Piece, kind: BrushKind, x: number, z: number, w: number, d: number, h: number, y = 0, color = 0) =>
    plan.add(piece, kind, x, z, w, d, h, y, color);
  const stairs = (x: number, z: number, width: number, sign: number, rise: number) =>
    plan.stairs('z', x, z, width, sign, rise, 8, 22);
  // Two covered elevated bridges with a clear ground route outboard.
  for (const s of [-1, 1]) {
    const x = 432 * s;
    add('bridge', 'siteA', x, 0, 151, 400, 64);
    stairs(x, -376, 151, 1, 8);
    stairs(x, 376, 151, -1, 8);
    add('roof', 'metal', x, 0, 196, 434, 19, 201).deck = true;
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
  return {
    solids: plan.solids, half: MAP_HALF, gravity: 1, crowd: 8,
    pads: [pad(246, 60, 0, 432, 60, 220, 345), pad(-246, -60, 0, -432, -60, 220, 345)],
    emerald: EMERALD_SPAWNS, crimson: CRIMSON_SPAWNS,
    solo: [...EMERALD_SPAWNS.slice(0, 5), ...CRIMSON_SPAWNS.slice(0, 5), ...points([-435, 80, 64], [432, 124, 64], [254, 24], [-265, -30])],
    powers: powers(['rail', 0, 0], ['double', 432, -40, 220], ['armor', -432, 40, 220], ['speed', 432, 0, 64], ['health', -432, 0, 64],
      ['health', 0, -400], ['health', 0, 400]),
  };
}

const PLANS: Record<ArenaId, () => MapPlan> = { mirage, apex, harbour, vault, moon };
const METAL: ReadonlySet<Piece> = new Set(['bridge', 'hull', 'bulwark', 'mezzanine', 'perch', 'module', 'reactor', 'core', 'tuberoof', 'dome', 'landing']);
const loaded = new Map<ArenaId, ArenaMap>();

/** Maps never change, so every room and the client's artwork share one copy. */
export function loadMap(id: ArenaId): ArenaMap {
  const known = loaded.get(id);
  if (known) return known;
  const { solids, ...plan } = PLANS[id]();
  for (const solid of solids) {
    const deck = METAL.has(solid.piece) || solid.piece === 'stairs' && id !== 'mirage';
    solid.surface = solid.kind === 'metal' || deck ? 'metal' : solid.kind === 'crate' ? 'wood' : 'stone';
  }
  const map: ArenaMap = { id, brushes: solids, ...plan };
  loaded.set(id, map);
  return map;
}

export function buildBrushes(id: ArenaId = 'mirage'): readonly Solid[] {
  return loadMap(id).brushes;
}

export function teamSpawns(team: TeamId, id: ArenaId = 'mirage'): readonly Waypoint[] {
  return loadMap(id)[team];
}

const graphs = new Map<ArenaId, NavGraph>();

/** The multiplayer bots drop off ledges and ride the pads like everyone else. */
export function battleNav(id: ArenaId): NavGraph {
  let graph = graphs.get(id);
  if (!graph) {
    const map = loadMap(id);
    graphs.set(id, graph = navigation(map, { start: map.emerald[0]!, headroom: 76, agile: true }));
  }
  return graph;
}

/** Solo play: tall enough for a Warden, and strictly on foot. */
export function createArena(id: ArenaId): Arena {
  const map = loadMap(id);
  let nav: NavGraph | undefined;
  return {
    ...map, spawns: id === 'apex' ? SKY_SPAWNS : ENEMY_SPAWNS,
    // Public rooms never run pathfinding here. Build it on the first solo deployment.
    get nav() { return nav ??= navigation(map, { start: PLAYER_SPAWN, headroom: 111, agile: false }); },
  };
}
