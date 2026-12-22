// Small polygon helpers used by the wind and current fields.

import type { Vec2 } from '../core/math';
import type { Polygon } from '../core/types';

export function centroid(poly: Polygon): Vec2 {
  let x = 0;
  let y = 0;
  for (const p of poly) {
    x += p.x;
    y += p.y;
  }
  return { x: x / poly.length, y: y / poly.length };
}

export function pointInPolygon(p: Vec2, poly: Polygon): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]!;
    const b = poly[j]!;
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/**
 * Distance along the ray o + s·dir (s ≥ 0, dir unit) to the first edge of poly,
 * or Infinity if the ray misses it.
 */
export function rayPolygonDistance(o: Vec2, dir: Vec2, poly: Polygon): number {
  let best = Infinity;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[j]!;
    const b = poly[i]!;
    const ex = b.x - a.x;
    const ey = b.y - a.y;
    const den = dir.x * ey - dir.y * ex;
    if (Math.abs(den) < 1e-12) continue;
    const ox = a.x - o.x;
    const oy = a.y - o.y;
    const s = (ox * ey - oy * ex) / den; // along the ray
    const u = (ox * dir.y - oy * dir.x) / den; // along the edge
    if (s >= 0 && u >= 0 && u <= 1 && s < best) best = s;
  }
  return best;
}

/** Axis-aligned square approximating a round pile. */
export function circlePolygon(c: Vec2, r: number): Polygon {
  return [
    { x: c.x - r, y: c.y - r },
    { x: c.x + r, y: c.y - r },
    { x: c.x + r, y: c.y + r },
    { x: c.x - r, y: c.y + r },
  ];
}
