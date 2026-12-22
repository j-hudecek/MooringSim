// Planar geometry helpers for map building and validation. Owner: maps stream.
// Pure functions, world frame, metres.
import { add, cross, rotate, scale, sub, vec } from '../core/math';
import type { Vec2 } from '../core/math';
import type { MooredBoat, Polygon } from '../core/types';

const EPS = 1e-6;

/** Axis-aligned rectangle, CCW. */
export function rect(x0: number, y0: number, x1: number, y1: number): Polygon {
  const [ax, bx] = x0 < x1 ? [x0, x1] : [x1, x0];
  const [ay, by] = y0 < y1 ? [y0, y1] : [y1, y0];
  return [vec(ax, ay), vec(bx, ay), vec(bx, by), vec(ax, by)];
}

/**
 * Oriented rectangle in a local frame (`u` along, `v` = u rotated +90°), CCW.
 * Spans s0..s1 along `u` and t0..t1 along `v`, measured from `origin`.
 */
export function frameRect(origin: Vec2, u: Vec2, s0: number, s1: number, t0: number, t1: number): Polygon {
  const v = vec(-u.y, u.x);
  const p = (s: number, t: number): Vec2 => add(origin, add(scale(u, s), scale(v, t)));
  const [sa, sb] = s0 < s1 ? [s0, s1] : [s1, s0];
  const [ta, tb] = t0 < t1 ? [t0, t1] : [t1, t0];
  return [p(sa, ta), p(sb, ta), p(sb, tb), p(sa, tb)];
}

/** Rectangle centred on `c`, length along `heading`, width across it. */
export function orientedRect(c: Vec2, heading: number, length: number, width: number): Polygon {
  const u = vec(Math.cos(heading), Math.sin(heading));
  return frameRect(c, u, -length / 2, length / 2, -width / 2, width / 2);
}

export const unit = (angle: number): Vec2 => vec(Math.cos(angle), Math.sin(angle));
export const angleOf = (v: Vec2): number => Math.atan2(v.y, v.x);

/** Signed area (CCW positive). */
export function signedArea(poly: Polygon): number {
  let a = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i]!;
    const q = poly[(i + 1) % poly.length]!;
    a += p.x * q.y - q.x * p.y;
  }
  return a / 2;
}

export function centroid(poly: Polygon): Vec2 {
  const a = signedArea(poly);
  if (Math.abs(a) < EPS) {
    const s = poly.reduce((acc, p) => add(acc, p), vec());
    return scale(s, 1 / Math.max(poly.length, 1));
  }
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i]!;
    const q = poly[(i + 1) % poly.length]!;
    const f = p.x * q.y - q.x * p.y;
    cx += (p.x + q.x) * f;
    cy += (p.y + q.y) * f;
  }
  return vec(cx / (6 * a), cy / (6 * a));
}

export function bbox(poly: Polygon): { min: Vec2; max: Vec2 } {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of poly) {
    minX = Math.min(minX, p.x); minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x); maxY = Math.max(maxY, p.y);
  }
  return { min: vec(minX, minY), max: vec(maxX, maxY) };
}

/** Ray-casting point-in-polygon (boundary points may go either way). */
export function pointInPolygon(p: Vec2, poly: Polygon): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]!;
    const b = poly[j]!;
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

export function distPointSegment(p: Vec2, a: Vec2, b: Vec2): number {
  const ab = sub(b, a);
  const l2 = ab.x * ab.x + ab.y * ab.y;
  const t = l2 < EPS ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * ab.x + (p.y - a.y) * ab.y) / l2));
  return Math.hypot(p.x - (a.x + ab.x * t), p.y - (a.y + ab.y * t));
}

export function distToBoundary(p: Vec2, poly: Polygon): number {
  let d = Infinity;
  for (let i = 0; i < poly.length; i++) d = Math.min(d, distPointSegment(p, poly[i]!, poly[(i + 1) % poly.length]!));
  return d;
}

/** Inside and at least `margin` away from the boundary. */
export function strictlyInside(p: Vec2, poly: Polygon, margin = 1e-4): boolean {
  return pointInPolygon(p, poly) && distToBoundary(p, poly) > margin;
}

/** Signed distance: negative inside the polygon. */
export function signedDistance(p: Vec2, poly: Polygon): number {
  const d = distToBoundary(p, poly);
  return pointInPolygon(p, poly) ? -d : d;
}

const orient = (a: Vec2, b: Vec2, c: Vec2): number => cross(sub(b, a), sub(c, a));

/** Segments cross at a single interior point (touching / collinear overlap does not count). */
export function segmentsProperlyIntersect(a: Vec2, b: Vec2, c: Vec2, d: Vec2, eps = 1e-9): boolean {
  const scaleAB = Math.hypot(b.x - a.x, b.y - a.y);
  const scaleCD = Math.hypot(d.x - c.x, d.y - c.y);
  const e1 = eps * scaleAB;
  const e2 = eps * scaleCD;
  const o1 = orient(a, b, c), o2 = orient(a, b, d);
  const o3 = orient(c, d, a), o4 = orient(c, d, b);
  return ((o1 > e1 && o2 < -e1) || (o1 < -e1 && o2 > e1)) && ((o3 > e2 && o4 < -e2) || (o3 < -e2 && o4 > e2));
}

/** True if a polygon's edges cross each other (non-adjacent edges). */
export function isSelfIntersecting(poly: Polygon): boolean {
  const n = poly.length;
  for (let i = 0; i < n; i++) {
    const a = poly[i]!, b = poly[(i + 1) % n]!;
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      if (segmentsProperlyIntersect(a, b, poly[j]!, poly[(j + 1) % n]!)) return true;
    }
  }
  return false;
}

/**
 * Interiors overlap by more than `tol` (shared edges or touching corners do not count).
 * Works for simple polygons; tests edge crossings plus vertex/edge-midpoint containment.
 */
export function polygonsOverlap(a: Polygon, b: Polygon, tol = 1e-4): boolean {
  const ba = bbox(a), bb = bbox(b);
  if (ba.max.x <= bb.min.x + tol || bb.max.x <= ba.min.x + tol || ba.max.y <= bb.min.y + tol || bb.max.y <= ba.min.y + tol) return false;
  for (let i = 0; i < a.length; i++) {
    const p = a[i]!, q = a[(i + 1) % a.length]!;
    for (let j = 0; j < b.length; j++) {
      if (segmentsProperlyIntersect(p, q, b[j]!, b[(j + 1) % b.length]!)) return true;
    }
  }
  const probes = (poly: Polygon): Vec2[] => {
    const out: Vec2[] = [centroid(poly)];
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i]!, q = poly[(i + 1) % poly.length]!;
      out.push(p, scale(add(p, q), 0.5));
    }
    return out;
  };
  // Centroid probe is only meaningful when it lies inside its own polygon (convex-ish shapes).
  const inA = probes(a).filter((p, i) => i > 0 || pointInPolygon(p, a));
  const inB = probes(b).filter((p, i) => i > 0 || pointInPolygon(p, b));
  return inA.some((p) => strictlyInside(p, b, tol)) || inB.some((p) => strictlyInside(p, a, tol));
}

/** Disk overlaps polygon interior by more than `tol`. */
export function circleOverlapsPolygon(c: Vec2, r: number, poly: Polygon, tol = 1e-4): boolean {
  return pointInPolygon(c, poly) || distToBoundary(c, poly) < r - tol;
}

export function transformPoint(p: Vec2, origin: Vec2, heading: number): Vec2 {
  return add(origin, rotate(p, heading));
}

// ───────────────────────── Moored-boat footprints ─────────────────────────

/** Base hull length (m) for `scale` = 1 of generic hulls. */
export const GENERIC_BASE_LOA = 10;

const BEAM_TABLE: [number, number][] = [[6, 2.4], [8, 2.9], [9.8, 3.3], [12, 3.9], [15.8, 4.7], [20, 5.4], [24.4, 6.0], [30, 6.9], [40, 8.2]];

/** Typical beam for a yacht of the given LOA (interpolated from the boat set + marina tables). */
export function beamForLoa(loa: number): number {
  const first = BEAM_TABLE[0]!;
  if (loa <= first[0]) return first[1] * (loa / first[0]);
  for (let i = 1; i < BEAM_TABLE.length; i++) {
    const [l1, b1] = BEAM_TABLE[i]!;
    const [l0, b0] = BEAM_TABLE[i - 1]!;
    if (loa <= l1) return b0 + ((b1 - b0) * (loa - l0)) / (l1 - l0);
  }
  const last = BEAM_TABLE[BEAM_TABLE.length - 1]!;
  return last[1] * (loa / last[0]);
}

export function mooredBoatDims(b: MooredBoat): { loa: number; beam: number; bowsprit: number; davits: number } {
  const loa = b.loa ?? GENERIC_BASE_LOA * b.scale;
  return { loa, beam: b.beam ?? beamForLoa(loa), bowsprit: b.bowsprit ?? 0, davits: b.davits ?? 0 };
}

/** Conservative footprint (rectangle incl. bowsprit and davits) of a moored boat. */
export function mooredBoatFootprint(b: MooredBoat): Polygon {
  const d = mooredBoatDims(b);
  return frameRect(b.pos, unit(b.heading), -d.loa / 2 - d.davits, d.loa / 2 + d.bowsprit, -d.beam / 2, d.beam / 2);
}
