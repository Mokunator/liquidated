import { GRAVITY, JUMP_VELOCITY, PLAYER_RADIUS, STEP_HEIGHT } from '../constants.ts';
import type { Brush, Waypoint, World } from '../types.ts';

const CELL = 48, SAMPLES = 6;

export interface NavGraph { points: Waypoint[]; edges: number[][] }
interface NavOptions {
  start: Waypoint;
  /** Clear height above a floor, so nobody is routed under something too low. */
  headroom: number;
  /** Also link ledges to the floor below, floors within a jump, and pads to their landings. */
  agile: boolean;
}

/** The highest ledge a standing jump clears comfortably. */
export const leapHeight = (gravity: number): number => 0.8 * JUMP_VELOCITY ** 2 / (2 * GRAVITY * gravity);

const walkable = (b: Brush, agile: boolean): boolean => b.kind === 'siteA' || b.kind === 'ramp' || agile && !!b.deck;

/** Every height somebody can stand at on this spot, lowest first. The graph
 * follows real treads and supports, so a waypoint cannot route a bot through
 * waist-high cover, and a catwalk doesn't hide the ground beneath it. */
function floors(x: number, z: number, brushes: readonly Brush[], clearance: number, { headroom, agile }: NavOptions, out: number[]): number[] {
  out.length = 0;
  out.push(0);
  for (const b of brushes) {
    if (walkable(b, agile) && x + PLAYER_RADIUS > b.minx && x - PLAYER_RADIUS < b.maxx
      && z + PLAYER_RADIUS > b.minz && z - PLAYER_RADIUS < b.maxz && !out.includes(b.maxy)) out.push(b.maxy);
  }
  for (const b of brushes) {
    if (b.maxy <= 0) continue;
    const r = walkable(b, agile) ? PLAYER_RADIUS : clearance;
    if (x + r <= b.minx || x - r >= b.maxx || z + r <= b.minz || z - r >= b.maxz) continue;
    for (let i = out.length - 1; i >= 0; i--) if (b.maxy > out[i]! && b.miny < out[i]! + headroom) out.splice(i, 1);
  }
  return out.sort((a, b) => a - b);
}

const scratch: number[] = [];

/** Walk the segment. Returns whether it ends on the other waypoint's floor. */
function leads(a: Waypoint, b: Waypoint, brushes: readonly Brush[], options: NavOptions, leap: number): boolean {
  let height = a.y;
  for (let i = 1; i <= SAMPLES; i++) {
    const t = i / SAMPLES;
    const levels = floors(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t, brushes, 18, options, scratch);
    let next = -Infinity, below = -Infinity, above = -Infinity;
    for (const y of levels) {
      if (Math.abs(y - height) <= STEP_HEIGHT && (next === -Infinity || Math.abs(y - height) < Math.abs(next - height))) next = y;
      if (y < height) below = y;
      else if (above === -Infinity && y > height && y <= height + leap) above = y;
    }
    if (next === -Infinity && options.agile) next = b.y > height + STEP_HEIGHT && above !== -Infinity ? above : below;
    if (next === -Infinity) return false;
    height = next;
  }
  return Math.abs(height - b.y) < 1;
}

export function navigation({ brushes, half, gravity, pads }: World, options: NavOptions): NavGraph {
  const { start, agile } = options, leap = leapHeight(gravity);
  const reach = Math.floor((half - 60) / CELL), grid = 2 * reach + 1;
  const cells: number[][] = [], points: Waypoint[] = [], edges: number[][] = [];
  const levels: number[] = [];
  for (let row = 0; row < grid; row++) for (let col = 0; col < grid; col++) {
    const x = (col - reach) * CELL, z = (row - reach) * CELL, here: number[] = [];
    cells.push(here);
    for (const y of [...floors(x, z, brushes, 21, options, levels)]) {
      const id = points.length;
      here.push(id);
      points.push({ x, y, z });
      edges.push([]);
      for (let dz = -1; dz <= 0; dz++) for (let dx = -1; dx <= (dz === 0 ? -1 : 1); dx++) {
        if (row + dz < 0 || col + dx < 0 || col + dx >= grid) continue;
        for (const other of cells[(row + dz) * grid + col + dx]!) {
          const p = points[id]!, q = points[other]!;
          if (leads(p, q, brushes, options, leap)) edges[id]!.push(other);
          if (leads(q, p, brushes, options, leap)) edges[other]!.push(id);
        }
      }
    }
  }
  if (agile) for (const p of pads) {
    const from = nearestWaypoint(points, p.x, p.z, p.y), to = nearestWaypoint(points, p.tx, p.tz, p.ty);
    if (Math.abs(points[to]!.y - p.ty) < 1 && !edges[from]!.includes(to)) edges[from]!.push(to);
  }
  // Decorative recesses narrower than a grid cell can yield isolated samples.
  // Only the playable component may be selected as a pursuit destination.
  const origin = nearestWaypoint(points, start.x, start.z, start.y);
  const remap = new Int32Array(points.length).fill(-1);
  const queue = [origin];
  remap[origin] = 0;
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
    // A floor above or below is much further away than it looks on the grid.
    const d = dx * dx + dz * dz + (y === undefined ? 0 : 9 * (p.y - y) ** 2);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return best;
}

// One search at a time per process, so the working arrays are shared and only
// ever grow to the largest map in use.
let came = new Int32Array(0), cost = new Float32Array(0), rank = new Float32Array(0), closed = new Uint8Array(0);
const heap: number[] = [];

function lift(i: number): void {
  const id = heap[i]!;
  while (i > 0) {
    const parent = (i - 1) >> 1;
    if (rank[heap[parent]!]! <= rank[id]!) break;
    heap[i] = heap[parent]!;
    i = parent;
  }
  heap[i] = id;
}

function popNearest(): number {
  const top = heap[0]!, last = heap.pop()!;
  if (!heap.length) return top;
  let i = 0;
  for (;;) {
    let child = 2 * i + 1;
    if (child >= heap.length) break;
    if (child + 1 < heap.length && rank[heap[child + 1]!]! < rank[heap[child]!]!) child++;
    if (rank[heap[child]!]! >= rank[last]!) break;
    heap[i] = heap[child]!;
    i = child;
  }
  heap[i] = last;
  return top;
}

export function findPath(
  points: readonly Waypoint[],
  edges: readonly number[][],
  start: number,
  goal: number,
  out: number[],
): boolean {
  out.length = 0;
  const a = points[start], b = points[goal], n = points.length;
  if (!a || !b) return false;
  if (came.length < n) {
    came = new Int32Array(n); cost = new Float32Array(n); rank = new Float32Array(n); closed = new Uint8Array(n);
  }
  came.fill(-1, 0, n);
  cost.fill(Infinity, 0, n);
  closed.fill(0, 0, n);
  heap.length = 0;
  cost[start] = 0;
  rank[start] = Math.hypot(b.x - a.x, b.z - a.z);
  heap.push(start);
  while (heap.length) {
    const current = popNearest();
    if (closed[current]) continue; // a stale entry, already reached by a shorter route
    if (current === goal) {
      for (let c = current; c !== -1; c = came[c]!) out.push(c);
      out.reverse();
      return true;
    }
    closed[current] = 1;
    const from = points[current]!;
    for (const next of edges[current]!) {
      if (closed[next]) continue;
      const to = points[next]!;
      const total = cost[current]! + Math.hypot(to.x - from.x, to.z - from.z, to.y - from.y);
      if (total >= cost[next]!) continue;
      came[next] = current;
      cost[next] = total;
      rank[next] = total + Math.hypot(b.x - to.x, b.z - to.z);
      heap.push(next);
      lift(heap.length - 1);
    }
  }
  return false;
}
