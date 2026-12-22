// Map schema validation (PLAN.md §5.1). Owner: maps stream.
import type { Vec2 } from '../core/math';
import type { Berth, CurrentSpec, MapData, Polygon } from '../core/types';
import {
  centroid,
  circleOverlapsPolygon,
  isSelfIntersecting,
  mooredBoatFootprint,
  orientedRect,
  pointInPolygon,
  polygonsOverlap,
  signedArea,
} from './geometry';

export interface ValidationResult {
  ok: boolean;
  errors: string[];
}

const finite = (p: Vec2): boolean => Number.isFinite(p.x) && Number.isFinite(p.y);

function inBounds(p: Vec2, map: MapData, tol = 0.01): boolean {
  const { min, max } = map.bounds;
  return p.x >= min.x - tol && p.x <= max.x + tol && p.y >= min.y - tol && p.y <= max.y + tol;
}

function checkPolygon(poly: Polygon, label: string, errors: string[]): boolean {
  if (!Array.isArray(poly) || poly.length < 3) {
    errors.push(`${label}: polygon needs at least 3 vertices`);
    return false;
  }
  if (!poly.every(finite)) {
    errors.push(`${label}: non-finite vertex`);
    return false;
  }
  if (Math.abs(signedArea(poly)) < 1e-3) {
    errors.push(`${label}: degenerate polygon (zero area)`);
    return false;
  }
  if (isSelfIntersecting(poly)) {
    errors.push(`${label}: self-intersecting polygon`);
    return false;
  }
  return true;
}

function checkCurrent(spec: CurrentSpec, label: string, errors: string[]): void {
  switch (spec.kind) {
    case 'uniform':
      if (!finite(spec.velocity)) errors.push(`${label}: non-finite velocity`);
      if (spec.tidalPeriod !== undefined && !(spec.tidalPeriod > 0)) errors.push(`${label}: tidalPeriod must be > 0`);
      break;
    case 'river':
      if (spec.centreline.length < 2 || !spec.centreline.every(finite)) errors.push(`${label}: river centreline needs ≥ 2 finite points`);
      if (!(spec.halfWidth > 0)) errors.push(`${label}: river halfWidth must be > 0`);
      if (!(spec.maxSpeed >= 0) || !Number.isFinite(spec.maxSpeed)) errors.push(`${label}: river maxSpeed must be ≥ 0`);
      break;
    case 'composite':
      if (spec.parts.length === 0) errors.push(`${label}: composite current has no parts`);
      spec.parts.forEach((p, i) => checkCurrent(p, `${label}.parts[${i}]`, errors));
      break;
    default:
      errors.push(`${label}: unknown current kind`);
  }
}

/** Static obstacles as polygons (land, quays, pontoons) — not moored boats. */
export function solidPolygons(map: MapData): { poly: Polygon; label: string }[] {
  return [
    ...map.land.map((poly, i) => ({ poly, label: `land[${i}]` })),
    ...map.quays.map((poly, i) => ({ poly, label: `quays[${i}]` })),
    ...map.pontoons.map((poly, i) => ({ poly, label: `pontoons[${i}]` })),
  ];
}

export function circles(map: MapData): { pos: Vec2; radius: number; label: string }[] {
  return [
    ...map.piles.map((c, i) => ({ ...c, label: `piles[${i}]` })),
    ...(map.buoys ?? []).map((c, i) => ({ ...c, label: `buoys[${i}]` })),
  ];
}

/** Point lies inside any static obstacle or moored boat. Returns a label or null. */
export function obstacleAt(map: MapData, p: Vec2): string | null {
  for (const s of solidPolygons(map)) if (pointInPolygon(p, s.poly)) return s.label;
  for (const c of circles(map)) if (Math.hypot(p.x - c.pos.x, p.y - c.pos.y) < c.radius) return c.label;
  for (let i = 0; i < map.mooredBoats.length; i++) if (pointInPolygon(p, mooredBoatFootprint(map.mooredBoats[i]!))) return `mooredBoats[${i}]`;
  return null;
}

/**
 * Validate a map: polygon sanity, bounds, berths clear of land/structures/boats,
 * start in open water, target berth exists and is free. Land may extend past bounds.
 */
export function validateMap(map: MapData): ValidationResult {
  const errors: string[] = [];
  if (!map.id) errors.push('id: empty');
  if (!map.name) errors.push('name: empty');

  const { min, max } = map.bounds;
  if (!finite(min) || !finite(max) || !(min.x < max.x && min.y < max.y)) {
    errors.push('bounds: min must be < max');
    return { ok: false, errors };
  }

  // Polygon sanity + bounds.
  const solids = solidPolygons(map).filter((s) => checkPolygon(s.poly, s.label, errors));
  for (const s of solids) {
    if (s.label.startsWith('land')) continue; // terrain may run past the edge
    if (!s.poly.every((p) => inBounds(p, map))) errors.push(`${s.label}: outside bounds`);
  }
  for (const c of circles(map)) {
    if (!finite(c.pos) || !(c.radius > 0)) errors.push(`${c.label}: invalid position or radius`);
    else if (!inBounds(c.pos, map)) errors.push(`${c.label}: outside bounds`);
  }
  map.bollards.forEach((b, i) => {
    if (!finite(b) || !inBounds(b, map)) errors.push(`bollards[${i}]: invalid or outside bounds`);
  });
  (map.wind.shelters ?? []).forEach((s, i) => checkPolygon(s, `wind.shelters[${i}]`, errors));

  // Moored boats.
  const boatPolys: Polygon[] = [];
  map.mooredBoats.forEach((b, i) => {
    const label = `mooredBoats[${i}]`;
    if (!finite(b.pos) || !Number.isFinite(b.heading) || !(b.scale > 0) || (b.loa !== undefined && !(b.loa > 0))) {
      errors.push(`${label}: invalid pose or size`);
      return;
    }
    const fp = mooredBoatFootprint(b);
    boatPolys.push(fp);
    if (!fp.every((p) => inBounds(p, map))) errors.push(`${label}: outside bounds`);
    for (const s of solids) if (polygonsOverlap(fp, s.poly, 0.05)) errors.push(`${label}: overlaps ${s.label}`);
    for (const c of circles(map)) if (circleOverlapsPolygon(c.pos, c.radius, fp, 0.05)) errors.push(`${label}: overlaps ${c.label}`);
    for (let j = 0; j < i; j++) {
      const other = boatPolys[j];
      if (other && polygonsOverlap(fp, other, 0.05)) errors.push(`${label}: overlaps mooredBoats[${j}]`);
    }
  });

  // Berths.
  const ids = new Set<string>();
  for (const berth of map.berths) {
    const label = `berth '${berth.id}'`;
    if (!berth.id) errors.push('berth: empty id');
    if (ids.has(berth.id)) errors.push(`${label}: duplicate id`);
    ids.add(berth.id);
    if (!Number.isFinite(berth.heading)) errors.push(`${label}: non-finite heading`);
    if (!(berth.headingTolerance > 0 && berth.headingTolerance <= Math.PI)) errors.push(`${label}: headingTolerance must be in (0, π]`);
    if (!checkPolygon(berth.zone, `${label}.zone`, errors)) continue;
    if (!berth.zone.every((p) => inBounds(p, map))) errors.push(`${label}: zone outside bounds`);
    for (const s of solids) if (polygonsOverlap(berth.zone, s.poly)) errors.push(`${label}: zone overlaps ${s.label}`);
    for (const c of circles(map)) if (circleOverlapsPolygon(c.pos, c.radius, berth.zone)) errors.push(`${label}: zone overlaps ${c.label}`);
    if (!berth.occupied) {
      boatPolys.forEach((fp, i) => {
        if (polygonsOverlap(berth.zone, fp, 0.05)) errors.push(`${label}: free berth overlaps mooredBoats[${i}]`);
      });
    }
    if (berth.approach) {
      const a = berth.approach.pos;
      if (!finite(a) || !inBounds(a, map)) errors.push(`${label}: approach outside bounds`);
      else {
        const hit = obstacleAt(map, a);
        if (hit) errors.push(`${label}: approach inside ${hit}`);
      }
    }
    if (berth.length !== undefined && !(berth.length > 0)) errors.push(`${label}: length must be > 0`);
    if (berth.width !== undefined && !(berth.width > 0)) errors.push(`${label}: width must be > 0`);
  }

  if (map.targetBerthId !== undefined) {
    const target = map.berths.find((b) => b.id === map.targetBerthId);
    if (!target) errors.push(`targetBerthId '${map.targetBerthId}' does not exist`);
    else if (target.occupied) errors.push(`target berth '${target.id}' is occupied`);
  }

  // Start.
  const s = map.start;
  if (!finite(s.pos) || !Number.isFinite(s.heading) || !Number.isFinite(s.speed)) errors.push('start: non-finite pose');
  else {
    if (!inBounds(s.pos, map)) errors.push('start: outside bounds');
    const hit = obstacleAt(map, s.pos);
    if (hit) errors.push(`start: inside ${hit}`);
  }

  // Environment.
  checkCurrent(map.current, 'current', errors);
  const w = map.wind;
  if (!Number.isFinite(w.fromDirection)) errors.push('wind: non-finite direction');
  if (!(w.speed >= 0) || !Number.isFinite(w.speed)) errors.push('wind: speed must be ≥ 0');
  if (!(w.gustiness >= 0 && w.gustiness <= 1)) errors.push('wind: gustiness must be in [0, 1]');
  if (map.timeLimit !== undefined && !(map.timeLimit > 0)) errors.push('timeLimit must be > 0');

  return { ok: errors.length === 0, errors };
}

export function assertValidMap(map: MapData): MapData {
  const r = validateMap(map);
  if (!r.ok) throw new Error(`Invalid map '${map.id}':\n  ${r.errors.join('\n  ')}`);
  return map;
}

/**
 * Does a hull of `loa` × `beam` fit in the berth? Places the hull rectangle at the
 * zone centroid with the berth heading and requires it inside the zone and clear
 * of every obstacle and moored boat.
 */
export function berthFits(map: MapData, berth: Berth, loa: number, beam: number): boolean {
  const hull = orientedRect(centroid(berth.zone), berth.heading, loa, beam);
  if (!hull.every((p) => pointInPolygon(p, berth.zone))) return false;
  for (const s of solidPolygons(map)) if (polygonsOverlap(hull, s.poly)) return false;
  for (const c of circles(map)) if (circleOverlapsPolygon(c.pos, c.radius, hull)) return false;
  for (const b of map.mooredBoats) if (polygonsOverlap(hull, mooredBoatFootprint(b))) return false;
  return true;
}
