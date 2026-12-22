// Ground wind field (PLAN.md §3.7): mean wind + slow OU speed/direction drift
// + travelling gust/lull patches + sheltering downwind of buildings.
//
// Everything is a pure function of (p, t) given the seed: the OU series are
// generated lazily in order, and gust patches live on a hashed lattice that
// moves downwind, so query order never changes the result.

import { DEG, type Vec2 } from '../core/math';
import { createRng, type Rng } from '../core/rng';
import type { GustPatch, Polygon, WindSpec } from '../core/types';
import { pointInPolygon, rayPolygonDistance } from './geometry';
import { OuSeries } from './ou';

/** Hard bound on the direction deviation from the mean (product decision: ≤ ~±15°, never a swing). */
export const MAX_DIRECTION_DEVIATION = 14 * DEG;

/** Tunables of the wind model. Defaults are scaled by WindSpec.gustiness where noted. */
export interface WindTuning {
  /** Correlation time of the slow direction shifts, s. */
  directionTau: number;
  /** Stationary std of the direction OU before saturation, rad (× 2·gustiness, so 0 gustiness = steady). */
  directionSigma: number;
  /** Correlation time of the field-wide speed drift, s. */
  speedTau: number;
  /** Stationary std of the field-wide relative speed drift (× gustiness). */
  speedSigma: number;
  /** Peak relative strength of a gust/lull patch (× gustiness). 0.6 → ±30 % at gustiness 0.5. */
  patchStrength: number;
  /** Extra direction veer inside a full-strength gust, rad. */
  patchVeer: number;
  /** Lattice cell size along / across the wind, m. One patch at most per cell and epoch. */
  cellAlong: number;
  cellCross: number;
  /** Patch 1/e radii range along / across the wind, m. */
  radiusAlong: [number, number];
  radiusCross: [number, number];
  /** Patch lifetime range, s. */
  life: [number, number];
  /** Probability that a cell holds a patch in a given epoch. */
  patchProbability: number;
  /** Probability that a patch is a gust (rest are lulls). */
  gustFraction: number;
  /** Patch drift speed as a fraction of the mean wind speed. */
  patchSpeedFactor: number;
  /** Max fractional wind reduction right behind a shelter. */
  shelterMax: number;
  /** Wake e-folding length in shelter heights. */
  shelterWakeHeights: number;
}

export const defaultWindTuning: WindTuning = {
  directionTau: 90,
  directionSigma: 6 * DEG,
  speedTau: 25,
  speedSigma: 0.1,
  patchStrength: 0.6,
  patchVeer: 4 * DEG,
  cellAlong: 110,
  cellCross: 80,
  radiusAlong: [25, 55],
  radiusCross: [15, 35],
  life: [40, 100],
  patchProbability: 0.65,
  gustFraction: 0.6,
  patchSpeedFactor: 0.9,
  shelterMax: 0.75,
  shelterWakeHeights: 8,
};

interface Patch {
  /** Centre in the moving wind frame (s' along, c across), m. */
  s: number;
  c: number;
  ra: number;
  rc: number;
  /** Signed peak strength. */
  amp: number;
  /** Direction offset inside the patch, as a fraction (-1..1) of WindTuning.patchVeer. */
  veer: number;
  /** Absolute birth time and life, s. */
  born: number;
  life: number;
}

interface CellTiming {
  period: number;
  phase: number;
}

const SHELTER_OFFSETS = [-4, -2, 0, 2, 4];

export class WindField {
  private readonly tune: WindTuning;
  private readonly g: number;
  private readonly fromDir: number;
  private readonly speed: number;
  /** Unit vector the air moves toward (mean), and the cross-wind unit (90° CCW). */
  private readonly d: Vec2;
  private readonly n: Vec2;
  private readonly patchSpeed: number;
  private readonly dirOu: OuSeries;
  private readonly speedOu: OuSeries;
  private readonly latticeSeed: number;
  private readonly cells = new Map<string, Patch | null>();
  private readonly timing = new Map<string, CellTiming>();
  private readonly shelters: Polygon[];
  private readonly shelterHeight: number;

  constructor(spec: WindSpec, rng: Rng, tuning: Partial<WindTuning> = {}) {
    this.tune = { ...defaultWindTuning, ...tuning };
    this.g = Math.max(0, Math.min(1, spec.gustiness));
    this.fromDir = spec.fromDirection;
    this.speed = Math.max(0, spec.speed);
    this.d = { x: -Math.cos(spec.fromDirection), y: -Math.sin(spec.fromDirection) };
    this.n = { x: -this.d.y, y: this.d.x };
    this.patchSpeed = this.tune.patchSpeedFactor * this.speed;
    const t = this.tune;
    this.dirOu = new OuSeries(rng.fork('wind-direction'), t.directionTau, t.directionSigma * 2 * this.g);
    this.speedOu = new OuSeries(rng.fork('wind-speed'), t.speedTau, t.speedSigma * this.g);
    this.latticeSeed = Math.floor(rng.fork('wind-gusts').next() * 4294967296);
    this.shelters = spec.shelters ?? [];
    this.shelterHeight = spec.shelterHeight ?? 8;
  }

  /** Deviation of the local wind direction from the mean (rad, + = backed/CCW). Always |dev| < MAX_DIRECTION_DEVIATION. */
  directionDeviation(p: Vec2, t: number): number {
    const raw = this.dirOu.at(t) + this.tune.patchVeer * this.patchSum(p, t, true);
    return MAX_DIRECTION_DEVIATION * Math.tanh(raw / MAX_DIRECTION_DEVIATION);
  }

  /** Relative speed factor before sheltering (1 = mean). */
  speedFactor(p: Vec2, t: number): number {
    const raw = this.speedOu.at(t) + this.patchSum(p, t, false);
    // Soft limits so stacked patches cannot produce absurd values.
    return 1 + 0.6 * Math.tanh(raw / 0.6);
  }

  /** Fraction of wind left after sheltering, 0..1. */
  shelterFactor(p: Vec2, downwind: Vec2): number {
    if (this.shelters.length === 0) return 1;
    const up = { x: -downwind.x, y: -downwind.y };
    const cross = { x: -downwind.y, y: downwind.x };
    const L = this.tune.shelterWakeHeights * this.shelterHeight;
    let f = 1;
    for (const poly of this.shelters) {
      if (pointInPolygon(p, poly)) return 0;
      let red = 0;
      for (const off of SHELTER_OFFSETS) {
        const o = { x: p.x + cross.x * off, y: p.y + cross.y * off };
        const dist = rayPolygonDistance(o, up, poly);
        if (dist < Infinity) red += this.tune.shelterMax * Math.exp(-dist / L);
      }
      f *= 1 - red / SHELTER_OFFSETS.length;
    }
    return f;
  }

  windAt(p: Vec2, t: number): Vec2 {
    if (this.speed === 0) return { x: 0, y: 0 };
    const dir = this.fromDir + this.directionDeviation(p, t) + Math.PI; // direction the air moves toward
    const down = { x: Math.cos(dir), y: Math.sin(dir) };
    const s = this.speed * this.speedFactor(p, t) * this.shelterFactor(p, down);
    return { x: down.x * s, y: down.y * s };
  }

  gustPatches(t: number, region?: { min: Vec2; max: Vec2 }): GustPatch[] {
    if (this.speed === 0 || this.g === 0) return [];
    const r = region ?? { min: { x: -500, y: -500 }, max: { x: 500, y: 500 } };
    // Region extent in the moving wind frame.
    const corners = [r.min, { x: r.max.x, y: r.min.y }, r.max, { x: r.min.x, y: r.max.y }];
    let s0 = Infinity, s1 = -Infinity, c0 = Infinity, c1 = -Infinity;
    for (const q of corners) {
      const s = q.x * this.d.x + q.y * this.d.y - this.patchSpeed * t;
      const c = q.x * this.n.x + q.y * this.n.y;
      s0 = Math.min(s0, s); s1 = Math.max(s1, s);
      c0 = Math.min(c0, c); c1 = Math.max(c1, c);
    }
    const t_ = this.tune;
    const margin = 2 * t_.radiusAlong[1];
    const out: GustPatch[] = [];
    const axis = Math.atan2(this.d.y, this.d.x);
    const vel = { x: this.d.x * this.patchSpeed, y: this.d.y * this.patchSpeed };
    for (let i = Math.floor((s0 - margin) / t_.cellAlong); i <= Math.floor((s1 + margin) / t_.cellAlong); i++) {
      for (let j = Math.floor((c0 - margin) / t_.cellCross); j <= Math.floor((c1 + margin) / t_.cellCross); j++) {
        const p = this.patchFor(i, j, t);
        if (!p) continue;
        const strength = p.amp * envelope(p, t);
        if (strength === 0) continue;
        const sw = p.s + this.patchSpeed * t;
        out.push({
          pos: { x: this.d.x * sw + this.n.x * p.c, y: this.d.y * sw + this.n.y * p.c },
          axis,
          radiusAlong: p.ra,
          radiusCross: p.rc,
          strength,
          velocity: vel,
        });
      }
    }
    return out;
  }

  /** Sum of patch strengths at p (signed), or of the patches' normalised veer (-1..1) weights. */
  private patchSum(p: Vec2, t: number, veer: boolean): number {
    if (this.g === 0) return 0;
    const t_ = this.tune;
    const s = p.x * this.d.x + p.y * this.d.y - this.patchSpeed * t;
    const c = p.x * this.n.x + p.y * this.n.y;
    const i0 = Math.floor(s / t_.cellAlong);
    const j0 = Math.floor(c / t_.cellCross);
    let sum = 0;
    for (let i = i0 - 1; i <= i0 + 1; i++) {
      for (let j = j0 - 1; j <= j0 + 1; j++) {
        const q = this.patchFor(i, j, t);
        if (!q) continue;
        const e = ((s - q.s) / q.ra) ** 2 + ((c - q.c) / q.rc) ** 2;
        if (e > 9) continue;
        const w = Math.exp(-e) * envelope(q, t);
        sum += w * (veer ? q.veer : q.amp);
      }
    }
    return sum;
  }

  private cellTiming(i: number, j: number): CellTiming {
    const key = `${i},${j}`;
    let ct = this.timing.get(key);
    if (!ct) {
      const r = createRng(hash3(this.latticeSeed, i, j, 0x7fffffff));
      const t_ = this.tune;
      const period = r.range(t_.life[1], t_.life[1] * 1.6);
      ct = { period, phase: r.range(0, period) };
      if (this.timing.size > 50000) this.timing.clear();
      this.timing.set(key, ct);
    }
    return ct;
  }

  /** The patch living in cell (i, j) at time t, if any. Cells are sized so neighbours never overlap a lot. */
  private patchFor(i: number, j: number, t: number): Patch | null {
    const ct = this.cellTiming(i, j);
    const epoch = Math.floor((t + ct.phase) / ct.period);
    const key = `${i},${j},${epoch}`;
    let p = this.cells.get(key);
    if (p === undefined) {
      const r = createRng(hash3(this.latticeSeed, i, j, epoch));
      const t_ = this.tune;
      if (r.next() >= t_.patchProbability) {
        p = null;
      } else {
        const gust = r.next() < t_.gustFraction;
        const ra = r.range(t_.radiusAlong[0], t_.radiusAlong[1]);
        const rc = r.range(t_.radiusCross[0], t_.radiusCross[1]);
        const life = r.range(t_.life[0], t_.life[1]);
        const born = epoch * ct.period - ct.phase + r.range(0, ct.period - life);
        // Keep the centre away from cell edges so the 3×3 neighbourhood covers the 3σ footprint.
        const s = (i + r.range(0.3, 0.7)) * t_.cellAlong;
        const c = (j + r.range(0.3, 0.7)) * t_.cellCross;
        const amp = (gust ? 1 : -0.7) * r.range(0.5, 1) * t_.patchStrength * this.g;
        p = { s, c, ra, rc, amp, veer: r.range(-1, 1), born, life };
      }
      if (this.cells.size > 50000) this.cells.clear();
      this.cells.set(key, p);
    }
    return p;
  }
}

function envelope(p: Patch, t: number): number {
  const x = (t - p.born) / p.life;
  if (x <= 0 || x >= 1) return 0;
  return Math.sin(Math.PI * x) ** 2;
}

function hash3(seed: number, i: number, j: number, k: number): number {
  let h = seed ^ Math.imul(i, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h ^= Math.imul(j, 0xc2b2ae35);
  h = Math.imul(h ^ (h >>> 13), 0x27d4eb2f);
  h ^= Math.imul(k, 0x165667b1);
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  return (h ^ (h >>> 15)) >>> 0;
}
