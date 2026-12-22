import type { Brush, BrushKind, TeamId, Waypoint } from './types.ts';
import { MAP_HALF, MAP_WALL } from './constants.ts';

function brush(
  minx: number,
  miny: number,
  minz: number,
  maxx: number,
  maxy: number,
  maxz: number,
  kind: BrushKind,
): Brush {
  return { minx, miny, minz, maxx, maxy, maxz, kind };
}

function wall(
  minx: number,
  minz: number,
  maxx: number,
  maxz: number,
  height = 168,
  kind: BrushKind = 'wall',
): Brush {
  return brush(minx, 0, minz, maxx, height, maxz, kind);
}

function crate(
  x: number,
  z: number,
  sx: number,
  sy: number,
  sz: number,
  y = 0,
  kind: BrushKind = 'crate',
): Brush {
  return brush(x, y, z, x + sx, y + sy, z + sz, kind);
}

function stairs(
  minx: number,
  minz: number,
  maxx: number,
  maxz: number,
  steps: number,
  rise: number,
  alongZ: boolean,
  dir: 1 | -1,
): Brush[] {
  const out: Brush[] = [];
  for (let i = 0; i < steps; i++) {
    const h = rise * (i + 1);
    if (alongZ) {
      const span = (maxz - minz) / steps;
      const z0 = dir > 0 ? minz + span * i : maxz - span * (i + 1);
      const z1 = z0 + span;
      out.push(brush(minx, 0, z0, maxx, h, z1, 'ramp'));
    } else {
      const span = (maxx - minx) / steps;
      const x0 = dir > 0 ? minx + span * i : maxx - span * (i + 1);
      const x1 = x0 + span;
      out.push(brush(x0, 0, minz, x1, h, maxz, 'ramp'));
    }
  }
  return out;
}

export const EMERALD_SPAWNS = [
  { x: 0, y: 0, z: -500 },
  { x: -78, y: 0, z: -528 },
  { x: 78, y: 0, z: -528 },
];

export const CRIMSON_SPAWNS = [
  { x: 0, y: 0, z: 500 },
  { x: -78, y: 0, z: 528 },
  { x: 78, y: 0, z: 528 },
];

export const PLAYER_SPAWN = EMERALD_SPAWNS[0]!;

export const ENEMY_SPAWNS = [
  { x: 0, y: 0, z: 500 },
  { x: -90, y: 0, z: 520 },
  { x: 90, y: 0, z: 520 },
  { x: -340, y: 0, z: 360 },
  { x: 340, y: 64, z: 280 },
  { x: -340, y: 0, z: 80 },
  { x: 340, y: 64, z: 80 },
  { x: 0, y: 0, z: 220 },
  { x: -180, y: 0, z: 140 },
  { x: 180, y: 0, z: 140 },
  { x: -40, y: 96, z: 20 },
  { x: 40, y: 96, z: -20 },
];

export function teamSpawns(team: TeamId): typeof EMERALD_SPAWNS {
  return team === 'emerald' ? EMERALD_SPAWNS : CRIMSON_SPAWNS;
}

export function buildBrushes(): Brush[] {
  const H = MAP_HALF;
  const W = MAP_WALL;
  const brushes: Brush[] = [];

  brushes.push(brush(-H, -24, -H, H, 0, H, 'floor'));
  brushes.push(wall(-H, H - W, H, H, 196));
  brushes.push(wall(-H, -H, H, -H + W, 196));
  brushes.push(wall(-H, -H, -H + W, H, 196));
  brushes.push(wall(H - W, -H, H, H, 196));

  // Spawn courtyard walls and market crates
  brushes.push(wall(-220, -H + W, -196, -470, 132, 'trim'));
  brushes.push(wall(196, -H + W, 220, -470, 132, 'trim'));
  brushes.push(crate(-156, -560, 48, 34, 40));
  brushes.push(crate(108, -560, 48, 34, 40));
  brushes.push(crate(-70, -470, 36, 28, 28, 0, 'crate'));
  brushes.push(crate(34, -470, 36, 28, 28, 0, 'crate'));

  // Mid plaza archway bridge
  brushes.push(wall(-168, -28, -140, 28, 168, 'trim'));
  brushes.push(wall(140, -28, 168, 28, 168, 'trim'));
  brushes.push(brush(-168, 88, -28, 168, 108, 28, 'ramp'));
  brushes.push(...stairs(-36, -120, 36, -72, 5, 18, true, 1));
  brushes.push(...stairs(-36, 72, 36, 120, 5, 18, true, -1));

  // Market stalls / awning posts
  brushes.push(crate(-92, -210, 54, 42, 36));
  brushes.push(crate(38, -210, 54, 42, 36));
  brushes.push(crate(-40, 168, 80, 36, 28, 0, 'crate'));
  brushes.push(wall(-118, -248, -108, -168, 78, 'trim'));
  brushes.push(wall(108, -248, 118, -168, 78, 'trim'));

  // Lane separators with openings
  brushes.push(wall(-250, -392, -226, -90, 148, 'trim'));
  brushes.push(wall(-250, 50, -226, 392, 148, 'trim'));
  brushes.push(wall(226, -392, 250, -90, 148, 'trim'));
  brushes.push(wall(226, 50, 250, 392, 148, 'trim'));

  // B alley colonnade / tunnel
  brushes.push(wall(-430, -392, -406, 392, 156));
  brushes.push(wall(-392, -40, -368, 40, 92, 'trim'));
  brushes.push(wall(-392, 120, -368, 200, 92, 'trim'));
  brushes.push(brush(-400, 84, -20, -300, 100, 80, 'ramp'));
  brushes.push(crate(-400, -280, 42, 78, 70, 0, 'metal'));
  brushes.push(crate(-400, -70, 42, 78, 70, 0, 'metal'));
  brushes.push(crate(-392, 220, 48, 70, 64, 0, 'metal'));
  brushes.push(crate(-330, -180, 58, 40, 40));
  brushes.push(crate(-318, 60, 52, 36, 44, 0, 'metal'));

  // A-site terrace
  brushes.push(wall(406, -392, 430, 392, 156));
  brushes.push(brush(270, 48, -40, 406, 64, 320, 'siteA'));
  brushes.push(...stairs(270, -140, 360, -40, 5, 13, true, 1));
  brushes.push(brush(360, 48, -140, 406, 64, -40, 'ramp'));
  brushes.push(crate(300, 40, 46, 42, 40, 64, 'crate'));
  brushes.push(crate(348, 160, 40, 48, 44, 64, 'crate'));
  brushes.push(wall(286, 220, 360, 244, 36, 'trim'));
  brushes.push(crate(292, -220, 50, 38, 36));
  brushes.push(wall(270, 40, 292, 120, 28, 'trim'));

  // Plaza cover
  brushes.push(crate(-78, -300, 42, 38, 34));
  brushes.push(crate(42, -270, 38, 34, 38, 0, 'metal'));
  brushes.push(crate(-58, 290, 46, 36, 32));
  brushes.push(crate(68, 300, 40, 40, 36, 0, 'metal'));
  brushes.push(crate(-196, -16, 30, 42, 46));
  brushes.push(crate(166, -16, 30, 42, 46));

  return brushes;
}

export function buildWaypoints(): { points: Waypoint[]; edges: number[][] } {
  const points: Waypoint[] = [
    { x: 0, y: 0, z: -500 },
    { x: 0, y: 0, z: -360 },
    { x: 0, y: 0, z: -180 },
    { x: 0, y: 0, z: 0 },
    { x: 0, y: 0, z: 180 },
    { x: 0, y: 0, z: 360 },
    { x: 0, y: 0, z: 500 },
    { x: -340, y: 0, z: -360 },
    { x: -340, y: 0, z: -120 },
    { x: -340, y: 0, z: 80 },
    { x: -340, y: 0, z: 300 },
    { x: -340, y: 0, z: 360 },
    { x: 340, y: 0, z: -360 },
    { x: 340, y: 0, z: -140 },
    { x: 340, y: 64, z: 80 },
    { x: 340, y: 64, z: 220 },
    { x: 340, y: 64, z: 300 },
    { x: -180, y: 0, z: -180 },
    { x: 180, y: 0, z: -180 },
    { x: -180, y: 0, z: 180 },
    { x: 180, y: 0, z: 180 },
    { x: 0, y: 96, z: 0 },
    { x: -78, y: 0, z: -528 },
    { x: 78, y: 0, z: -528 },
    { x: -78, y: 0, z: 528 },
    { x: 78, y: 0, z: 528 },
    { x: -200, y: 0, z: -430 },
    { x: 200, y: 0, z: -430 },
    { x: -200, y: 0, z: 430 },
    { x: 200, y: 0, z: 430 },
  ];

  const links: Array<[number, number]> = [
    [0, 1], [0, 22], [0, 23], [22, 26], [26, 7], [23, 27], [27, 12],
    [1, 2], [1, 7], [1, 12],
    [2, 3], [2, 17], [2, 18],
    [3, 4], [3, 17], [3, 18], [3, 19], [3, 20], [3, 21],
    [4, 5], [4, 19], [4, 20],
    [5, 6], [5, 11], [5, 16],
    [6, 24], [6, 25], [24, 28], [28, 11], [25, 29], [29, 16],
    [7, 8], [8, 9], [9, 10], [10, 11],
    [8, 17], [9, 3], [10, 19],
    [12, 13], [13, 14], [14, 15], [15, 16],
    [13, 18], [14, 3], [15, 20],
    [17, 8], [18, 13], [19, 10], [20, 15],
    [2, 21], [4, 21],
  ];

  const edges: number[][] = points.map(() => []);
  for (const [a, b] of links) {
    edges[a]!.push(b);
    edges[b]!.push(a);
  }
  return { points, edges };
}

export function nearestWaypoint(points: readonly Waypoint[], x: number, z: number): number {
  let best = 0;
  let bestD = Infinity;
  for (let i = 0; i < points.length; i++) {
    const p = points[i]!;
    const dx = p.x - x;
    const dz = p.z - z;
    const d = dx * dx + dz * dz;
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return best;
}

const _open: number[] = [];
const _came: number[] = [];
const _g: number[] = [];
const _f: number[] = [];
const _closed: Uint8Array = new Uint8Array(128);

export function findPath(
  points: readonly Waypoint[],
  edges: readonly number[][],
  start: number,
  goal: number,
  out: number[],
): boolean {
  out.length = 0;
  if (start === goal) {
    out.push(goal);
    return true;
  }
  const n = points.length;
  _open.length = 0;
  for (let i = 0; i < n; i++) {
    _came[i] = -1;
    _g[i] = Infinity;
    _f[i] = Infinity;
    _closed[i] = 0;
  }
  _g[start] = 0;
  const gp = points[goal]!;
  const sp = points[start]!;
  _f[start] = Math.hypot(gp.x - sp.x, gp.z - sp.z);
  _open.push(start);

  while (_open.length > 0) {
    let bestI = 0;
    let bestF = _f[_open[0]!]!;
    for (let i = 1; i < _open.length; i++) {
      const f = _f[_open[i]!]!;
      if (f < bestF) {
        bestF = f;
        bestI = i;
      }
    }
    const current = _open[bestI]!;
    _open[bestI] = _open[_open.length - 1]!;
    _open.pop();
    if (current === goal) {
      let c = current;
      while (c !== -1) {
        out.push(c);
        c = _came[c]!;
      }
      out.reverse();
      return true;
    }
    _closed[current] = 1;
    const neigh = edges[current]!;
    const cp = points[current]!;
    for (let i = 0; i < neigh.length; i++) {
      const nb = neigh[i]!;
      if (_closed[nb]) continue;
      const np = points[nb]!;
      const tentative = _g[current]! + Math.hypot(np.x - cp.x, np.z - cp.z);
      if (tentative >= _g[nb]!) continue;
      _came[nb] = current;
      _g[nb] = tentative;
      _f[nb] = tentative + Math.hypot(gp.x - np.x, gp.z - np.z);
      if (!_open.includes(nb)) _open.push(nb);
    }
  }
  return false;
}
