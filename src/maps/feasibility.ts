// Clearance grid + A* feasibility search (PLAN.md §5.3 step 5). Owner: maps stream.
// Obstacles are rasterised onto a grid, a Euclidean distance transform gives the
// clearance of every cell, and A* looks for a path on which a disk of radius
// ≈ 0.6·LOA never touches land, structures, piles, buoys or moored boats.
import { vec } from '../core/math';
import type { Vec2 } from '../core/math';
import type { MapData, Polygon } from '../core/types';
import { bbox, centroid, mooredBoatFootprint, pointInPolygon } from './geometry';
import { circles, solidPolygons } from './schema';

export interface ClearanceGrid {
  origin: Vec2;
  cell: number;
  nx: number;
  ny: number;
  /** Conservative clearance (m) from each cell centre to the nearest obstacle. */
  clearance: Float32Array;
}

const INF = 1e20;

/** 1-D squared Euclidean distance transform (Felzenszwalb & Huttenlocher). */
function edt1d(f: Float64Array, n: number, d: Float64Array, v: Int32Array, z: Float64Array): void {
  let k = 0;
  v[0] = 0;
  z[0] = -INF;
  z[1] = INF;
  for (let q = 1; q < n; q++) {
    let s = (f[q]! + q * q - (f[v[k]!]! + v[k]! * v[k]!)) / (2 * q - 2 * v[k]!);
    while (s <= z[k]!) {
      k--;
      s = (f[q]! + q * q - (f[v[k]!]! + v[k]! * v[k]!)) / (2 * q - 2 * v[k]!);
    }
    k++;
    v[k] = q;
    z[k] = s;
    z[k + 1] = INF;
  }
  k = 0;
  for (let q = 0; q < n; q++) {
    while (z[k + 1]! < q) k++;
    d[q] = (q - v[k]!) * (q - v[k]!) + f[v[k]!]!;
  }
}

export function buildClearanceGrid(map: MapData, cell: number): ClearanceGrid {
  const { min, max } = map.bounds;
  const nx = Math.max(2, Math.ceil((max.x - min.x) / cell));
  const ny = Math.max(2, Math.ceil((max.y - min.y) / cell));
  const blocked = new Uint8Array(nx * ny);
  const cx = (i: number): number => min.x + (i + 0.5) * cell;
  const cy = (j: number): number => min.y + (j + 0.5) * cell;
  const mark = (x: number, y: number): void => {
    const i = Math.floor((x - min.x) / cell);
    const j = Math.floor((y - min.y) / cell);
    if (i >= 0 && j >= 0 && i < nx && j < ny) blocked[j * nx + i] = 1;
  };
  const range = (lo: number, hi: number, o: number, n: number): [number, number] => [
    Math.max(0, Math.floor((lo - o) / cell)),
    Math.min(n - 1, Math.floor((hi - o) / cell)),
  ];

  const fillPolygon = (poly: Polygon): void => {
    const b = bbox(poly);
    const [i0, i1] = range(b.min.x, b.max.x, min.x, nx);
    const [j0, j1] = range(b.min.y, b.max.y, min.y, ny);
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) if (!blocked[j * nx + i] && pointInPolygon(vec(cx(i), cy(j)), poly)) blocked[j * nx + i] = 1;
    // Mark the cells the boundary passes through, so thin shapes are never missed.
    for (let k = 0; k < poly.length; k++) {
      const a = poly[k]!, c = poly[(k + 1) % poly.length]!;
      const steps = Math.ceil(Math.hypot(c.x - a.x, c.y - a.y) / (cell * 0.5)) + 1;
      for (let s = 0; s <= steps; s++) mark(a.x + ((c.x - a.x) * s) / steps, a.y + ((c.y - a.y) * s) / steps);
    }
  };

  for (const s of solidPolygons(map)) fillPolygon(s.poly);
  for (const b of map.mooredBoats) fillPolygon(mooredBoatFootprint(b));
  for (const c of circles(map)) {
    const [i0, i1] = range(c.pos.x - c.radius, c.pos.x + c.radius, min.x, nx);
    const [j0, j1] = range(c.pos.y - c.radius, c.pos.y + c.radius, min.y, ny);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const dx = Math.max(Math.abs(cx(i) - c.pos.x) - cell / 2, 0);
      const dy = Math.max(Math.abs(cy(j) - c.pos.y) - cell / 2, 0);
      if (dx * dx + dy * dy <= c.radius * c.radius) blocked[j * nx + i] = 1;
    }
    mark(c.pos.x, c.pos.y);
  }
  // The map edge is a wall.
  for (let i = 0; i < nx; i++) { blocked[i] = 1; blocked[(ny - 1) * nx + i] = 1; }
  for (let j = 0; j < ny; j++) { blocked[j * nx] = 1; blocked[j * nx + nx - 1] = 1; }

  // 2-D EDT: columns then rows.
  const n = Math.max(nx, ny);
  const f = new Float64Array(n), d = new Float64Array(n), z = new Float64Array(n + 1);
  const v = new Int32Array(n);
  const sq = new Float64Array(nx * ny);
  for (let i = 0; i < nx; i++) {
    for (let j = 0; j < ny; j++) f[j] = blocked[j * nx + i] ? 0 : INF;
    edt1d(f, ny, d, v, z);
    for (let j = 0; j < ny; j++) sq[j * nx + i] = d[j]!;
  }
  const clearance = new Float32Array(nx * ny);
  // An obstacle point can be anywhere in its blocked cell: subtract the half-diagonal.
  const slack = cell * Math.SQRT1_2;
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) f[i] = sq[j * nx + i]!;
    edt1d(f, nx, d, v, z);
    for (let i = 0; i < nx; i++) clearance[j * nx + i] = blocked[j * nx + i] ? 0 : Math.max(0, Math.sqrt(d[i]!) * cell - slack);
  }
  return { origin: min, cell, nx, ny, clearance };
}

export function clearanceAt(g: ClearanceGrid, p: Vec2): number {
  const i = Math.floor((p.x - g.origin.x) / g.cell);
  const j = Math.floor((p.y - g.origin.y) / g.cell);
  if (i < 0 || j < 0 || i >= g.nx || j >= g.ny) return 0;
  return g.clearance[j * g.nx + i]!;
}

/** Binary min-heap of grid indices keyed by f-score. */
class Heap {
  private items: number[] = [];
  constructor(private readonly key: Float64Array) {}
  get size(): number { return this.items.length; }
  push(x: number): void {
    const a = this.items;
    a.push(x);
    let i = a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.key[a[p]!]! <= this.key[a[i]!]!) break;
      [a[p], a[i]] = [a[i]!, a[p]!];
      i = p;
    }
  }
  pop(): number {
    const a = this.items;
    const top = a[0]!;
    const last = a.pop()!;
    if (a.length > 0) {
      a[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1;
        let m = i;
        if (l < a.length && this.key[a[l]!]! < this.key[a[m]!]!) m = l;
        if (r < a.length && this.key[a[r]!]! < this.key[a[m]!]!) m = r;
        if (m === i) break;
        [a[m], a[i]] = [a[i]!, a[m]!];
        i = m;
      }
    }
    return top;
  }
}

/** A* over cells whose clearance ≥ radius. Returns world-frame waypoints, or null. */
export function findPath(g: ClearanceGrid, from: Vec2, to: Vec2, radius: number): Vec2[] | null {
  const idx = (p: Vec2): number => {
    const i = Math.floor((p.x - g.origin.x) / g.cell);
    const j = Math.floor((p.y - g.origin.y) / g.cell);
    return i < 0 || j < 0 || i >= g.nx || j >= g.ny ? -1 : j * g.nx + i;
  };
  const s = idx(from), t = idx(to);
  if (s < 0 || t < 0) return null;
  const free = (k: number): boolean => g.clearance[k]! >= radius;
  if (!free(s) || !free(t)) return null;
  const N = g.nx * g.ny;
  const gs = new Float64Array(N).fill(Infinity);
  const fs = new Float64Array(N).fill(Infinity);
  const came = new Int32Array(N).fill(-1);
  const closed = new Uint8Array(N);
  const ti = t % g.nx, tj = Math.floor(t / g.nx);
  const h = (k: number): number => {
    const dx = Math.abs((k % g.nx) - ti), dy = Math.abs(Math.floor(k / g.nx) - tj);
    return Math.max(dx, dy) + (Math.SQRT2 - 1) * Math.min(dx, dy);
  };
  const heap = new Heap(fs);
  gs[s] = 0;
  fs[s] = h(s);
  heap.push(s);
  const nbr: [number, number, number][] = [
    [1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1],
    [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2],
  ];
  while (heap.size > 0) {
    const k = heap.pop();
    if (closed[k]) continue;
    if (k === t) break;
    closed[k] = 1;
    const i = k % g.nx, j = Math.floor(k / g.nx);
    for (const [di, dj, c] of nbr) {
      const ni = i + di, nj = j + dj;
      if (ni < 0 || nj < 0 || ni >= g.nx || nj >= g.ny) continue;
      const nk = nj * g.nx + ni;
      if (closed[nk] || !free(nk)) continue;
      if (di !== 0 && dj !== 0 && (!free(j * g.nx + ni) || !free(nj * g.nx + i))) continue; // no corner cutting
      const ng = gs[k]! + c;
      if (ng < gs[nk]!) {
        gs[nk] = ng;
        fs[nk] = ng + h(nk);
        came[nk] = k;
        heap.push(nk);
      }
    }
  }
  if (came[t] === -1 && s !== t) return null;
  const path: Vec2[] = [];
  for (let k = t; k !== -1; k = came[k]!) path.push(vec(g.origin.x + ((k % g.nx) + 0.5) * g.cell, g.origin.y + (Math.floor(k / g.nx) + 0.5) * g.cell));
  return path.reverse();
}

/** Grid resolution used for a boat of the given LOA. */
export const cellSizeFor = (loa: number): number => Math.min(2, Math.max(0.4, loa / 12));

export interface FeasibilityOptions {
  /** Player boat LOA, m. */
  loa: number;
  /** Clearance disk radius as a fraction of LOA (default 0.6). */
  clearanceFactor?: number;
  cell?: number;
  /** Defaults: map start → target berth approach (or zone centroid). */
  from?: Vec2;
  to?: Vec2;
  grid?: ClearanceGrid;
}

export interface FeasibilityResult {
  ok: boolean;
  reason?: string;
  path?: Vec2[];
  radius: number;
}

export function checkFeasibility(map: MapData, opts: FeasibilityOptions): FeasibilityResult {
  const radius = (opts.clearanceFactor ?? 0.6) * opts.loa;
  let to = opts.to;
  if (!to) {
    const target = map.berths.find((b) => b.id === map.targetBerthId);
    if (!target) return { ok: false, reason: 'no target berth', radius };
    to = target.approach?.pos ?? centroid(target.zone);
  }
  const from = opts.from ?? map.start.pos;
  const g = opts.grid ?? buildClearanceGrid(map, opts.cell ?? cellSizeFor(opts.loa));
  if (clearanceAt(g, from) < radius) return { ok: false, reason: `start clearance ${clearanceAt(g, from).toFixed(1)} m < ${radius.toFixed(1)} m`, radius };
  if (clearanceAt(g, to) < radius) return { ok: false, reason: `approach clearance ${clearanceAt(g, to).toFixed(1)} m < ${radius.toFixed(1)} m`, radius };
  const path = findPath(g, from, to, radius);
  return path ? { ok: true, path, radius } : { ok: false, reason: 'no path with the required clearance', radius };
}

/**
 * Walk from `p` along `dir` until the clearance reaches `radius` (+ margin).
 * Used to place a berth's approach point in clear water. Returns null if not found.
 */
export function findClearPoint(g: ClearanceGrid, p: Vec2, dir: Vec2, radius: number, maxDist: number): Vec2 | null {
  const l = Math.hypot(dir.x, dir.y) || 1;
  const u = vec(dir.x / l, dir.y / l);
  for (let s = 0; s <= maxDist; s += g.cell * 0.5) {
    const q = vec(p.x + u.x * s, p.y + u.y * s);
    if (clearanceAt(g, q) >= radius) return q;
  }
  return null;
}
