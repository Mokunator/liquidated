import { PLAYER_RADIUS, STEP_HEIGHT } from '../constants.ts';
import type { Brush, Waypoint } from '../types.ts';

const GRID = 25, CELL = 48;

// Use the tallest actor and extra corner clearance. The graph follows real
// treads and supports, so a waypoint cannot route a bot through waist-high cover.
function walkHeight(x: number, z: number, brushes: readonly Brush[], clearance: number): number {
  let y = 0;
  for (const b of brushes) {
    if (b.kind !== 'siteA' && b.kind !== 'ramp') continue;
    if (x + PLAYER_RADIUS <= b.minx || x - PLAYER_RADIUS >= b.maxx ||
        z + PLAYER_RADIUS <= b.minz || z - PLAYER_RADIUS >= b.maxz) continue;
    y = Math.max(y, b.maxy);
  }
  for (const b of brushes) {
    if (b.maxy <= y || b.miny >= y + 111 || b.kind === 'ramp' || b.kind === 'siteA') continue;
    if (x + clearance > b.minx && x - clearance < b.maxx && z + clearance > b.minz && z - clearance < b.maxz) return -Infinity;
  }
  return y;
}

function connected(a: Waypoint, b: Waypoint, brushes: readonly Brush[]): boolean {
  let height = a.y;
  for (let i = 1; i <= 6; i++) {
    const y = i === 6 ? b.y : walkHeight(a.x + (b.x - a.x) * i / 6, a.z + (b.z - a.z) * i / 6, brushes, 18);
    if (Math.abs(y - height) > STEP_HEIGHT) return false;
    height = y;
  }
  return true;
}

export function navigation(brushes: readonly Brush[]): { points: Waypoint[]; edges: number[][] } {
  const grid = new Int16Array(GRID * GRID).fill(-1);
  const points: Waypoint[] = [], edges: number[][] = [];
  for (let row = 0; row < GRID; row++) for (let col = 0; col < GRID; col++) {
    const x = (col - 12) * CELL, z = (row - 12) * CELL;
    const y = walkHeight(x, z, brushes, 21);
    if (!Number.isFinite(y)) continue;
    const id = points.length;
    grid[row * GRID + col] = id;
    const point = { x, y, z };
    points.push(point);
    edges.push([]);
    for (let dz = -1; dz <= 0; dz++) for (let dx = -1; dx <= (dz === 0 ? -1 : 1); dx++) {
      if (row + dz < 0 || col + dx < 0 || col + dx >= GRID) continue;
      const other = grid[(row + dz) * GRID + col + dx]!;
      if (other < 0 || !connected(point, points[other]!, brushes)) continue;
      edges[id]!.push(other);
      edges[other]!.push(id);
    }
  }
  // Decorative recesses narrower than a grid cell can yield isolated samples.
  // Only the playable component may be selected as a pursuit destination.
  const start = nearestWaypoint(points, 0, -510);
  const remap = new Int16Array(points.length).fill(-1);
  const queue = [start];
  remap[start] = 0;
  for (const id of queue) for (const neighbor of edges[id]!) {
    if (remap[neighbor]! >= 0) continue;
    remap[neighbor] = queue.length;
    queue.push(neighbor);
  }
  return { points: queue.map(i => points[i]!), edges: queue.map(i => edges[i]!.map(j => remap[j]!)) };
}

export function nearestWaypoint(points: readonly Waypoint[], x: number, z: number, y?: number): number {
  let best = 0;
  let bestD = Infinity;
  for (let i = 0; i < points.length; i++) {
    const p = points[i]!;
    const dx = p.x - x;
    const dz = p.z - z;
    const d = dx * dx + dz * dz + (y === undefined ? 0 : (p.y - y) ** 2);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return best;
}

const _open: number[] = new Array(GRID * GRID);
const _came = new Int16Array(GRID * GRID);
const _g = new Float32Array(GRID * GRID);
const _f = new Float32Array(GRID * GRID);
const _closed = new Uint8Array(GRID * GRID);

export function findPath(
  points: readonly Waypoint[],
  edges: readonly number[][],
  start: number,
  goal: number,
  out: number[],
): boolean {
  out.length = 0;
  if (!points[start] || !points[goal]) return false;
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
