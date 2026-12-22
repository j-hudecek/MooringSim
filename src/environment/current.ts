// Water current field (PLAN.md §3.8): uniform with tide, river profile along a
// centreline, composites, plus cheap analytic slack-water wakes and eddies
// downstream of piers, pontoons and piles.

import type { Vec2 } from '../core/math';
import type { CurrentSpec, Polygon } from '../core/types';
import { centroid } from './geometry';

/** Default tidal period: semidiurnal M2 constituent, s. */
export const M2_PERIOD = 12.42 * 3600;

// ───────────────────────── Base field ─────────────────────────

interface RiverSeg {
  a: Vec2;
  dir: Vec2;
  len: number;
}

const riverCache = new WeakMap<object, RiverSeg[]>();

function riverSegments(spec: Extract<CurrentSpec, { kind: 'river' }>): RiverSeg[] {
  let segs = riverCache.get(spec);
  if (!segs) {
    segs = [];
    const pts = spec.centreline;
    for (let i = 0; i + 1 < pts.length; i++) {
      const a = pts[i]!;
      const b = pts[i + 1]!;
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      if (len < 1e-9) continue;
      segs.push({ a, dir: { x: (b.x - a.x) / len, y: (b.y - a.y) / len }, len });
    }
    riverCache.set(spec, segs);
  }
  return segs;
}

/**
 * River current: flows along the centreline (first point → last), speed
 * maxSpeed · (1 − |η|^k) where η = distance from centreline / halfWidth and
 * k = profileExponent (2 = parabolic; larger = flatter, more like a wide river).
 * Zero outside the channel. The channel continues straight past both ends.
 */
export function riverCurrent(spec: Extract<CurrentSpec, { kind: 'river' }>, p: Vec2): Vec2 {
  const segs = riverSegments(spec);
  if (segs.length === 0 || spec.halfWidth <= 0) return { x: 0, y: 0 };
  const dists = new Array<number>(segs.length);
  let best = Infinity;
  for (let i = 0; i < segs.length; i++) {
    const g = segs[i]!;
    const rx = p.x - g.a.x;
    const ry = p.y - g.a.y;
    let s = rx * g.dir.x + ry * g.dir.y;
    if (i > 0) s = Math.max(0, s);
    if (i < segs.length - 1) s = Math.min(g.len, s);
    const dist = Math.hypot(rx - s * g.dir.x, ry - s * g.dir.y);
    dists[i] = dist;
    best = Math.min(best, dist);
  }
  const eta = best / spec.halfWidth;
  if (eta >= 1) return { x: 0, y: 0 };
  const k = spec.profileExponent ?? 2;
  const speed = spec.maxSpeed * (1 - eta ** k);

  // Flow direction: average of nearby segment directions, weighted by how close
  // each is to being the nearest. Weights are continuous in p, so the direction
  // turns smoothly around bends instead of jumping where the nearest segment changes.
  let dx = 0;
  let dy = 0;
  for (let i = 0; i < segs.length; i++) {
    const w = Math.max(0, 1 - (dists[i]! - best) / spec.halfWidth) ** 2;
    dx += w * segs[i]!.dir.x;
    dy += w * segs[i]!.dir.y;
  }
  const l = Math.hypot(dx, dy) || 1;
  return { x: (dx / l) * speed, y: (dy / l) * speed };
}

/** Current from the declarative spec alone (no obstruction wakes). */
export function evalCurrent(spec: CurrentSpec, p: Vec2, t: number): Vec2 {
  switch (spec.kind) {
    case 'uniform': {
      const amp = spec.tidalAmplitude ?? 0;
      if (amp === 0) return spec.velocity;
      const period = spec.tidalPeriod ?? M2_PERIOD;
      const f = 1 + amp * Math.sin((2 * Math.PI * t) / period + (spec.tidalPhase ?? 0));
      return { x: spec.velocity.x * f, y: spec.velocity.y * f };
    }
    case 'river':
      return riverCurrent(spec, p);
    case 'composite': {
      let x = 0;
      let y = 0;
      for (const part of spec.parts) {
        const c = evalCurrent(part, p, t);
        x += c.x;
        y += c.y;
      }
      return { x, y };
    }
  }
}

// ───────────────────────── Obstruction wakes ─────────────────────────

export interface WakeTuning {
  /** Max velocity deficit right behind an obstruction (1 = dead slack). */
  maxDeficit: number;
  /** Strength of the reversed flow in the recirculation bubble, relative to the deficit. */
  reverse: number;
  /** Strength of the cross-flow that closes the eddy, relative to the local current. */
  eddyCross: number;
  /** Wake decay length = wakeWidths · width + wakeBase, m. */
  wakeWidths: number;
  wakeBase: number;
  /** Recirculation bubble length = bubbleWidths · width + bubbleBase, m. */
  bubbleWidths: number;
  bubbleBase: number;
  /** Lateral wake spreading rate (half-width grows by this × distance). */
  spread: number;
  /** Below this approach speed (m/s) an obstruction casts no wake. */
  minSpeed: number;
}

export const defaultWakeTuning: WakeTuning = {
  maxDeficit: 0.9,
  reverse: 0.6,
  eddyCross: 0.25,
  wakeWidths: 3,
  wakeBase: 5,
  bubbleWidths: 1.5,
  bubbleBase: 2,
  spread: 0.12,
  minSpeed: 0.02,
};

interface Obstruction {
  poly: Polygon;
  c: Vec2;
  /** Sample points used to find the approach flow (centroid + vertices). */
  samples: Vec2[];
  /** Bounding radius about c, m. */
  radius: number;
}

interface WakeFrame {
  e: Vec2; // flow direction (unit)
  nrm: Vec2; // 90° CCW of e
  aMin: number;
  aMax: number;
  bCentre: number;
  halfWidth: number;
  wakeLen: number;
  bubbleLen: number;
}

/**
 * Current field with obstruction wakes on top of a base field. The approach
 * flow of each obstruction is taken from the base field at its centroid and
 * vertices (fastest sample), so a pier jutting into a river picks up the
 * stream at its head, and wakes flip with the tide.
 */
export class CurrentField {
  private readonly obstacles: Obstruction[];
  private readonly tune: WakeTuning;
  private cacheT = NaN;
  private frames: (WakeFrame | null)[] = [];

  constructor(
    private readonly spec: CurrentSpec,
    obstructions: Polygon[] = [],
    tuning: Partial<WakeTuning> = {},
  ) {
    this.tune = { ...defaultWakeTuning, ...tuning };
    this.obstacles = obstructions
      .filter((poly) => poly.length >= 3)
      .map((poly) => {
        const c = centroid(poly);
        const radius = Math.max(...poly.map((q) => Math.hypot(q.x - c.x, q.y - c.y)));
        return { poly, c, samples: [c, ...poly], radius };
      });
  }

  base(p: Vec2, t: number): Vec2 {
    return evalCurrent(this.spec, p, t);
  }

  at(p: Vec2, t: number): Vec2 {
    let cur = this.base(p, t);
    if (this.obstacles.length === 0) return cur;
    const frames = this.framesAt(t);
    const T = this.tune;
    for (let k = 0; k < this.obstacles.length; k++) {
      const f = frames[k];
      if (!f) continue;
      const o = this.obstacles[k]!;
      const rx = p.x - o.c.x;
      const ry = p.y - o.c.y;
      const along = rx * f.e.x + ry * f.e.y;
      if (along < f.aMin) continue; // upstream
      const a = Math.max(0, along - f.aMax); // distance downstream of the rear face
      if (a > 5 * f.wakeLen) continue;
      const b = rx * f.nrm.x + ry * f.nrm.y - f.bCentre;
      const hw = f.halfWidth + T.spread * a;
      const lat = Math.exp(-((b / hw) ** 4));
      if (lat < 1e-4) continue;
      const ue = cur.x * f.e.x + cur.y * f.e.y;
      if (ue <= 0) continue;
      const deficit = T.maxDeficit * Math.exp(-a / f.wakeLen) * lat * (f.halfWidth / hw);
      const inBubble = a < f.bubbleLen;
      const bump = inBubble ? Math.sin((Math.PI * a) / f.bubbleLen) : 0;
      // Along-flow: slow down, reversing inside the recirculation bubble.
      const dAlong = -ue * deficit * (1 + T.reverse * bump);
      // Cross-flow: outward near the face, inward at the end of the bubble → closed eddies.
      const dCross = inBubble ? T.eddyCross * ue * lat * (b / hw) * Math.cos((Math.PI * a) / f.bubbleLen) : 0;
      cur = {
        x: cur.x + f.e.x * dAlong + f.nrm.x * dCross,
        y: cur.y + f.e.y * dAlong + f.nrm.y * dCross,
      };
    }
    return cur;
  }

  private framesAt(t: number): (WakeFrame | null)[] {
    if (t === this.cacheT) return this.frames;
    const T = this.tune;
    this.frames = this.obstacles.map((o) => {
      let best: Vec2 = { x: 0, y: 0 };
      let bestSp = 0;
      for (const q of o.samples) {
        const v = this.base(q, t);
        const sp = Math.hypot(v.x, v.y);
        if (sp > bestSp) {
          bestSp = sp;
          best = v;
        }
      }
      if (bestSp < T.minSpeed) return null;
      const e = { x: best.x / bestSp, y: best.y / bestSp };
      const nrm = { x: -e.y, y: e.x };
      let aMin = Infinity, aMax = -Infinity, bMin = Infinity, bMax = -Infinity;
      for (const q of o.poly) {
        const a = (q.x - o.c.x) * e.x + (q.y - o.c.y) * e.y;
        const b = (q.x - o.c.x) * nrm.x + (q.y - o.c.y) * nrm.y;
        aMin = Math.min(aMin, a); aMax = Math.max(aMax, a);
        bMin = Math.min(bMin, b); bMax = Math.max(bMax, b);
      }
      const width = bMax - bMin;
      return {
        e,
        nrm,
        aMin,
        aMax,
        bCentre: (bMin + bMax) / 2,
        halfWidth: width / 2,
        wakeLen: T.wakeWidths * width + T.wakeBase,
        bubbleLen: T.bubbleWidths * width + T.bubbleBase,
      };
    });
    this.cacheT = t;
    return this.frames;
  }
}
