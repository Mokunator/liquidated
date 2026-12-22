import type { Brush, BrushKind, TeamId, Waypoint } from './types.ts';
import { MAP_HALF } from './constants.ts';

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

export function teamSpawns(team: TeamId): typeof EMERALD_SPAWNS {
  return team === 'emerald' ? EMERALD_SPAWNS : CRIMSON_SPAWNS;
}

export function buildBrushes(): Brush[] {
  const H = MAP_HALF;
  const W = 24;
  const brushes: Brush[] = [];

  brushes.push(brush(-H, -24, -H, H, 0, H, 'floor'));
  brushes.push(wall(-H, H - W, H, H, 196));
  brushes.push(wall(-H, -H, H, -H + W, 196));
  brushes.push(wall(-H, -H, -H + W, H, 196));
  brushes.push(wall(H - W, -H, H, H, 196));

  // Emerald spawn shell
  brushes.push(wall(-196, -H + W, -172, -470, 150));
  brushes.push(wall(172, -H + W, 196, -470, 150));
  brushes.push(crate(-150, -560, 52, 40, 52));
  brushes.push(crate(98, -560, 52, 40, 52));
  brushes.push(crate(-128, -470, 44, 32, 28, 0, 'metal'));
  brushes.push(crate(84, -470, 44, 32, 28, 0, 'metal'));

  // Crimson spawn shell
  brushes.push(wall(-196, 470, -172, H - W, 150));
  brushes.push(wall(172, 470, 196, H - W, 150));
  brushes.push(crate(-150, 508, 52, 40, 52));
  brushes.push(crate(98, 508, 52, 40, 52));
  brushes.push(crate(-128, 442, 44, 32, 28, 0, 'metal'));
  brushes.push(crate(84, 442, 44, 32, 28, 0, 'metal'));

  // Mid lane walls with connector gaps
  brushes.push(wall(-128, -392, -104, -168));
  brushes.push(wall(-128, -72, -104, 72));
  brushes.push(wall(-128, 168, -104, 392));
  brushes.push(wall(104, -392, 128, -168));
  brushes.push(wall(104, -72, 128, 72));
  brushes.push(wall(104, 168, 128, 392));

  // Left crate alley
  brushes.push(wall(-430, -392, -406, -150));
  brushes.push(wall(-430, -40, -406, 150));
  brushes.push(wall(-430, 260, -406, 392));
  brushes.push(wall(-250, -392, -226, -150));
  brushes.push(wall(-250, -40, -226, 150));
  brushes.push(wall(-250, 260, -226, 392));
  brushes.push(crate(-390, -250, 48, 56, 48));
  brushes.push(crate(-330, -40, 52, 36, 36, 0, 'metal'));
  brushes.push(crate(-392, 180, 50, 64, 50));
  brushes.push(crate(-318, 300, 46, 40, 70));

  // Right long corridor
  brushes.push(wall(226, -392, 250, -80));
  brushes.push(wall(226, 40, 250, 200));
  brushes.push(wall(226, 300, 250, 392));
  brushes.push(wall(406, -392, 430, -80));
  brushes.push(wall(406, 40, 430, 200));
  brushes.push(wall(406, 300, 430, 392));
  brushes.push(crate(300, -250, 48, 52, 56));
  brushes.push(crate(348, 20, 40, 32, 72, 0, 'metal'));
  brushes.push(crate(292, 230, 54, 44, 44));

  // Mid cover and overhead catwalk
  brushes.push(crate(-36, -36, 72, 40, 72, 0, 'metal'));
  brushes.push(crate(-88, -210, 44, 56, 44));
  brushes.push(crate(44, 166, 44, 56, 44));
  brushes.push(crate(-28, 250, 56, 32, 36));
  brushes.push(crate(-28, -286, 56, 32, 36));
  brushes.push(...stairs(-36, -118, 36, -70, 4, 18, true, 1));
  brushes.push(brush(-110, 64, -70, 110, 80, 70, 'ramp'));
  brushes.push(...stairs(-36, 70, 36, 118, 4, 18, true, -1));
  brushes.push(crate(-96, -20, 28, 24, 28, 80, 'metal'));
  brushes.push(crate(68, -8, 28, 24, 28, 80, 'metal'));

  // Connector cover
  brushes.push(crate(-210, -20, 36, 40, 56));
  brushes.push(crate(174, -20, 36, 40, 56));
  brushes.push(crate(-200, -300, 40, 36, 36, 0, 'metal'));
  brushes.push(crate(160, 264, 40, 36, 36, 0, 'metal'));

  return brushes;
}

export function buildWaypoints(): { points: Waypoint[]; edges: number[][] } {
  const points: Waypoint[] = [
    { x: 0, y: 0, z: -500 }, // 0 emerald spawn
    { x: 0, y: 0, z: -360 }, // 1 emerald mid exit
    { x: 0, y: 0, z: -180 }, // 2 mid south
    { x: 0, y: 0, z: 0 }, // 3 mid
    { x: 0, y: 0, z: 180 }, // 4 mid north
    { x: 0, y: 0, z: 360 }, // 5 crimson mid exit
    { x: 0, y: 0, z: 500 }, // 6 crimson spawn
    { x: -340, y: 0, z: -360 }, // 7 emerald left
    { x: -340, y: 0, z: -120 }, // 8 left south
    { x: -340, y: 0, z: 80 }, // 9 left mid
    { x: -340, y: 0, z: 300 }, // 10 left north
    { x: -340, y: 0, z: 360 }, // 11 crimson left
    { x: 340, y: 0, z: -360 }, // 12 emerald right
    { x: 340, y: 0, z: -140 }, // 13 right south
    { x: 340, y: 0, z: 80 }, // 14 right mid
    { x: 340, y: 0, z: 300 }, // 15 right north
    { x: 340, y: 0, z: 360 }, // 16 crimson right
    { x: -180, y: 0, z: -180 }, // 17 mid-left south
    { x: 180, y: 0, z: -180 }, // 18 mid-right south
    { x: -180, y: 0, z: 180 }, // 19 mid-left north
    { x: 180, y: 0, z: 180 }, // 20 mid-right north
    { x: 0, y: 80, z: 0 }, // 21 catwalk
    { x: -78, y: 0, z: -528 }, // 22 emerald left spawn
    { x: 78, y: 0, z: -528 }, // 23 emerald right spawn
    { x: -78, y: 0, z: 528 }, // 24 crimson left spawn
    { x: 78, y: 0, z: 528 }, // 25 crimson right spawn
    { x: -200, y: 0, z: -430 }, // 26 emerald left exit
    { x: 200, y: 0, z: -430 }, // 27 emerald right exit
    { x: -200, y: 0, z: 430 }, // 28 crimson left exit
    { x: 200, y: 0, z: 430 }, // 29 crimson right exit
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
const _closed: Uint8Array = new Uint8Array(64);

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
