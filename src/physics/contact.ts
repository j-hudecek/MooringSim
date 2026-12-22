// Collisions between the player boat and the map: land, quays, pontoons, piles
// and moored boats (PLAN.md §3.10). Impulse-based response with friction and
// positional correction, run after each integration step.
//
// Severity is judged from the impact speed along the contact normal, against a
// limit that depends on what was hit, whether a fender took it, and the boat's
// mass (a heavy boat does more damage at the same speed). Above the limit the
// run ends.

import type { Vec2 } from '../core/math';
import { KNOT, bodyToWorld, worldToBody } from '../core/math';
import type { BoatConfig, BoatState, MapData, MooredBoat, Polygon } from '../core/types';
import { yachtOutline } from '../boats/geometry';
import { GENERIC_BASE_LOA, beamForLoa } from '../maps/geometry';

export type ColliderKind = 'land' | 'quay' | 'pontoon' | 'pile' | 'boat';

export interface Collider {
  kind: ColliderKind;
  label: string;
  /** World-frame polygon. */
  poly: Polygon;
  min: Vec2;
  max: Vec2;
}

export type Severity = 'touch' | 'bump' | 'crash';

export interface ContactEvent {
  t: number;
  kind: ColliderKind;
  label: string;
  /** World contact point. */
  point: Vec2;
  /** Closing speed along the contact normal at impact, m/s (≥ 0). */
  speed: number;
  /** Speed above which this impact would have been a crash, m/s. */
  limit: number;
  fendered: boolean;
  severity: Severity;
}

/** Mutable contact state carried by the world. */
export interface ContactState {
  colliders: Collider[];
  fendersOut: boolean;
  /** Impacts so far this run (most recent last). */
  events: ContactEvent[];
  /** The impact that ended the run, if any. */
  crash: ContactEvent | null;
  /** Colliders in contact during the previous step (to report each impact once). */
  touching: Set<string>;
}

// ───────────────────────── Tuning ─────────────────────────

/**
 * Crash limits for a 4.5 t boat (the 32 ft), as closing speed in knots.
 * Scaled by (4500 / mass)^0.25 for heavier boats.
 */
export const CRASH_LIMIT_KN = {
  structure: { bare: 1.5, fendered: 2.5 },
  boat: { bare: 1.0, fendered: 1.8 },
};
/** Fraction of the crash limit above which an impact counts as a bump (warning). */
export const BUMP_FRACTION = 0.4;
/** Closing speeds below this are ignored as events (resting contact). */
const MIN_EVENT_SPEED = 0.05;
/** A fender protects contacts within this distance of it (m). */
const FENDER_REACH = 0.9;
const RESTITUTION = { bare: 0.1, fendered: 0.35 };
const FRICTION = 0.3;
/** Penetration allowed before positional correction, m. */
const SLOP = 0.005;

export function crashLimit(kind: ColliderKind, fendered: boolean, mass: number): number {
  const base = kind === 'boat' ? CRASH_LIMIT_KN.boat : CRASH_LIMIT_KN.structure;
  return (fendered ? base.fendered : base.bare) * KNOT * (4500 / mass) ** 0.25;
}

// ───────────────────────── Colliders ─────────────────────────

/** Hull outline (body frame) of a moored boat, including bowsprit and davits. Shared with the renderer. */
export function mooredBoatShape(m: MooredBoat): { hull: Polygon; bowsprit?: Polygon; davits?: Polygon } {
  const loa = m.loa ?? GENERIC_BASE_LOA * m.scale;
  const beam = m.beam ?? beamForLoa(loa);
  const out: { hull: Polygon; bowsprit?: Polygon; davits?: Polygon } = { hull: yachtOutline(loa, beam) };
  if (m.bowsprit) out.bowsprit = rectBody(loa / 2 - 0.3, loa / 2 + m.bowsprit, 0.12);
  if (m.davits) out.davits = rectBody(-loa / 2 - m.davits, -loa / 2 + 0.2, beam * 0.3);
  return out;
}

function rectBody(x0: number, x1: number, halfW: number): Polygon {
  return [{ x: x0, y: -halfW }, { x: x1, y: -halfW }, { x: x1, y: halfW }, { x: x0, y: halfW }];
}

function place(poly: Polygon, pos: Vec2, heading: number): Polygon {
  return poly.map((v) => {
    const w = bodyToWorld(v, heading);
    return { x: pos.x + w.x, y: pos.y + w.y };
  });
}

function makeCollider(kind: ColliderKind, label: string, poly: Polygon): Collider {
  const min = { x: Infinity, y: Infinity };
  const max = { x: -Infinity, y: -Infinity };
  for (const p of poly) {
    min.x = Math.min(min.x, p.x);
    min.y = Math.min(min.y, p.y);
    max.x = Math.max(max.x, p.x);
    max.y = Math.max(max.y, p.y);
  }
  return { kind, label, poly, min, max };
}

/** Static colliders for a map. Buoys are left out: picking one up is the point. */
export function buildColliders(map: MapData): Collider[] {
  const out: Collider[] = [];
  map.land.forEach((p, i) => out.push(makeCollider('land', `the shore (land ${i})`, p)));
  map.quays.forEach((p, i) => out.push(makeCollider('quay', `the quay (${i})`, p)));
  map.pontoons.forEach((p, i) => out.push(makeCollider('pontoon', `a pontoon (${i})`, p)));
  map.piles.forEach((c, i) => {
    const n = 10;
    const poly = Array.from({ length: n }, (_, k) => ({
      x: c.pos.x + c.radius * Math.cos((2 * Math.PI * k) / n),
      y: c.pos.y + c.radius * Math.sin((2 * Math.PI * k) / n),
    }));
    out.push(makeCollider('pile', `a pile (${i})`, poly));
  });
  map.mooredBoats.forEach((m, i) => {
    const s = mooredBoatShape(m);
    const label = `a moored boat (${i})`;
    out.push(makeCollider('boat', label, place(s.hull, m.pos, m.heading)));
    if (s.bowsprit) out.push(makeCollider('boat', `${label} bowsprit`, place(s.bowsprit, m.pos, m.heading)));
    if (s.davits) out.push(makeCollider('boat', `${label} davits`, place(s.davits, m.pos, m.heading)));
  });
  return out;
}

export function createContactState(map: MapData | null): ContactState {
  return { colliders: map ? buildColliders(map) : [], fendersOut: true, events: [], crash: null, touching: new Set() };
}

// ───────────────────────── Geometry ─────────────────────────

function pointInPolygon(p: Vec2, poly: Polygon): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]!, b = poly[j]!;
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

function closestOnBoundary(p: Vec2, poly: Polygon): Vec2 {
  let best = poly[0]!;
  let bestD = Infinity;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[j]!, b = poly[i]!;
    const ex = b.x - a.x, ey = b.y - a.y;
    const l2 = ex * ex + ey * ey;
    const t = l2 > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * ex + (p.y - a.y) * ey) / l2)) : 0;
    const q = { x: a.x + t * ex, y: a.y + t * ey };
    const d = (q.x - p.x) ** 2 + (q.y - p.y) ** 2;
    if (d < bestD) {
      bestD = d;
      best = q;
    }
  }
  return best;
}

interface Contact {
  /** World contact point. */
  point: Vec2;
  /** Unit normal pushing the boat out of the obstacle. */
  n: Vec2;
  depth: number;
}

/** Deepest contact between the hull polygon and one obstacle polygon, or null. */
export function findContact(hull: Polygon, obstacle: Polygon): Contact | null {
  let best: Contact | null = null;
  const consider = (point: Vec2, target: Vec2) => {
    const dx = target.x - point.x, dy = target.y - point.y;
    const depth = Math.hypot(dx, dy);
    if (depth < 1e-9 || (best && depth <= best.depth)) return;
    best = { point, n: { x: dx / depth, y: dy / depth }, depth };
  };
  // Hull vertex inside the obstacle: push it to the obstacle's nearest edge.
  for (const p of hull) if (pointInPolygon(p, obstacle)) consider(p, closestOnBoundary(p, obstacle));
  // Obstacle vertex inside the hull: move the hull so its nearest edge passes the vertex.
  for (const q of obstacle) {
    if (!pointInPolygon(q, hull)) continue;
    const c = closestOnBoundary(q, hull);
    const dx = q.x - c.x, dy = q.y - c.y;
    const depth = Math.hypot(dx, dy);
    if (depth < 1e-9 || (best && depth <= (best as Contact).depth)) continue;
    best = { point: q, n: { x: dx / depth, y: dy / depth }, depth };
  }
  return best;
}

// ───────────────────────── Response ─────────────────────────

export interface ContactMasses {
  /** Surge and sway mass including added mass, kg. */
  mx: number;
  my: number;
  /** Yaw inertia including added inertia, kg·m². */
  iz: number;
}

export function contactMasses(cfg: BoatConfig): ContactMasses {
  return {
    mx: cfg.mass * (1 + cfg.addedMass.surge),
    my: cfg.mass * (1 + cfg.addedMass.sway),
    iz: cfg.inertiaZ * (1 + cfg.addedMass.yaw),
  };
}

function isFendered(cfg: BoatConfig, s: BoatState, point: Vec2, fendersOut: boolean): boolean {
  if (!fendersOut) return false;
  const local = worldToBody({ x: point.x - s.pos.x, y: point.y - s.pos.y }, s.heading);
  return cfg.fenders.some((f) => Math.hypot(f.x - local.x, f.y - local.y) < FENDER_REACH);
}

/**
 * Detect and resolve contacts for one step. Mutates the boat state and the
 * contact state; returns new impact events from this step.
 */
export function resolveContacts(s: BoatState, cfg: BoatConfig, cs: ContactState, t: number): ContactEvent[] {
  if (!cs.colliders.length) return [];
  const hull = place(cfg.outline, s.pos, s.heading);
  const hmin = { x: Infinity, y: Infinity }, hmax = { x: -Infinity, y: -Infinity };
  for (const p of hull) {
    hmin.x = Math.min(hmin.x, p.x);
    hmin.y = Math.min(hmin.y, p.y);
    hmax.x = Math.max(hmax.x, p.x);
    hmax.y = Math.max(hmax.y, p.y);
  }
  const M = contactMasses(cfg);
  const events: ContactEvent[] = [];
  const touching = new Set<string>();

  for (const col of cs.colliders) {
    if (col.max.x < hmin.x || col.min.x > hmax.x || col.max.y < hmin.y || col.min.y > hmax.y) continue;
    const c = findContact(hull, col.poly);
    if (!c) continue;
    touching.add(col.label);

    const r = { x: c.point.x - s.pos.x, y: c.point.y - s.pos.y };
    const vg = bodyToWorld({ x: s.u, y: s.v }, s.heading);
    const vp = { x: vg.x - s.r * r.y, y: vg.y + s.r * r.x };
    const vn = vp.x * c.n.x + vp.y * c.n.y;
    const fendered = isFendered(cfg, s, c.point, cs.fendersOut);

    if (vn < 0) {
      const closing = -vn;
      if (!cs.touching.has(col.label) && closing > MIN_EVENT_SPEED) {
        const limit = crashLimit(col.kind, fendered, cfg.mass);
        const severity: Severity = closing >= limit ? 'crash' : closing >= BUMP_FRACTION * limit ? 'bump' : 'touch';
        const ev: ContactEvent = { t, kind: col.kind, label: col.label, point: { ...c.point }, speed: closing, limit, fendered, severity };
        events.push(ev);
        cs.events.push(ev);
        if (severity === 'crash' && !cs.crash) cs.crash = ev;
      }
      applyImpulse(s, M, r, c.n, vp, vn, fendered ? RESTITUTION.fendered : RESTITUTION.bare);
    }

    // Positional correction: push the hull out along the normal.
    const push = Math.max(0, c.depth - SLOP) * 0.8;
    s.pos.x += c.n.x * push;
    s.pos.y += c.n.y * push;
  }
  cs.touching = touching;
  return events;
}

function applyImpulse(s: BoatState, M: ContactMasses, r: Vec2, n: Vec2, vp: Vec2, vn: number, e: number): void {
  const invMassAlong = (d: Vec2): number => {
    const b = worldToBody(d, s.heading);
    return (b.x * b.x) / M.mx + (b.y * b.y) / M.my;
  };
  const apply = (dir: Vec2, j: number) => {
    const b = worldToBody(dir, s.heading);
    s.u += (j * b.x) / M.mx;
    s.v += (j * b.y) / M.my;
    s.r += (j * (r.x * dir.y - r.y * dir.x)) / M.iz;
  };

  const rxn = r.x * n.y - r.y * n.x;
  const jn = (-(1 + e) * vn) / (invMassAlong(n) + (rxn * rxn) / M.iz);
  apply(n, jn);

  // Coulomb friction along the tangent, capped at μ·jn.
  const vt = { x: vp.x - vn * n.x, y: vp.y - vn * n.y };
  const vtLen = Math.hypot(vt.x, vt.y);
  if (vtLen > 1e-6) {
    const tdir = { x: -vt.x / vtLen, y: -vt.y / vtLen };
    const rxt = r.x * tdir.y - r.y * tdir.x;
    const jtStop = vtLen / (invMassAlong(tdir) + (rxt * rxt) / M.iz);
    apply(tdir, Math.min(jtStop, FRICTION * jn));
  }
}
