// Shared generator helpers: difficulty bands, boat sampling, map transforms. Owner: maps stream.
import { DEG, KNOT, clamp, lerp, rotate, vec } from '../../core/math';
import type { Vec2 } from '../../core/math';
import type { Rng } from '../../core/rng';
import type { Berth, CurrentSpec, MapData, MooredBoat, Polygon, WindSpec } from '../../core/types';
import type { BoatDims } from '../builders';
import { beamForLoa } from '../geometry';

export interface Ctx {
  rng: Rng;
  /** Player boat LOA and (estimated) beam, m. */
  L: number;
  B: number;
  difficulty: number;
  /** Difficulty mapped to 0 (easiest) .. 1 (hardest). */
  t: number;
}

/** Output of a layout builder, in its local frame. */
export interface Built {
  map: MapData;
  /** Unit vector from the target berth into clear water (local frame), used to place the approach point. */
  approachDir: Vec2;
}

export const randInt = (rng: Rng, lo: number, hi: number): number => lo + Math.floor(rng.next() * (hi - lo + 1));
export const pick = <T>(rng: Rng, arr: readonly T[]): T => arr[Math.floor(rng.next() * arr.length)]!;
export const roundTo = (x: number, step: number): number => Math.round(x / step) * step;
export const ceilTo = (x: number, step: number): number => Math.ceil(x / step) * step;

// ───────────────────────── Difficulty bands ─────────────────────────

/** Spare berth length beyond the boat's LOA (m): generous when easy, tight when hard. */
export const lengthMargin = (c: Ctx): number => c.L * lerp(0.28, 0.08, c.t);
/** Spare berth width beyond the boat's beam (m). */
export const widthMargin = (c: Ctx): number => lerp(1.4, 0.5, c.t);
/** Heading tolerance for the moored check (rad). */
export const headingTolerance = (c: Ctx): number => lerp(15, 7, c.t) * DEG;

/** Mean wind speed (m/s) sampled from the difficulty band. */
export function windSpeed(c: Ctx): number {
  const lo = lerp(3, 15, c.t);
  const hi = lerp(8, 24, c.t);
  return c.rng.range(lo, hi) * KNOT;
}

export const gustiness = (c: Ctx, base = 0.1): number => clamp(base + 0.08 * c.difficulty + c.rng.range(-0.05, 0.05), 0, 0.9);

export function wind(c: Ctx, fromDirection: number, opts: { base?: number; shelters?: Polygon[] } = {}): WindSpec {
  const w: WindSpec = { fromDirection, speed: windSpeed(c), gustiness: gustiness(c, opts.base) };
  if (opts.shelters?.length) w.shelters = opts.shelters;
  return w;
}

// ───────────────────────── Boats ─────────────────────────

const HULL_COLOURS = ['#f4f4f0', '#e8e4d8', '#ffffff', '#1f3b5c', '#8b2a2a', '#2f5d50', '#d9d2b0', '#3a3a3a', '#6b7f3a', '#c9c3b5'];

/**
 * Sample a moored boat: LOA in [minLoa, maxExtent], some with a bowsprit or davits,
 * beam from the LOA table (capped by `maxBeam`). Overall extent never exceeds `maxExtent`.
 */
export function sampleBoat(rng: Rng, maxExtent: number, maxBeam: number, minLoa: number): BoatDims {
  const bowsprit = rng.next() < 0.15 ? roundTo(rng.range(0.6, 1.8), 0.1) : 0;
  const davits = rng.next() < 0.18 ? roundTo(rng.range(0.6, 1.1), 0.1) : 0;
  const hi = Math.max(maxExtent - bowsprit - davits, 4);
  const lo = Math.min(minLoa, hi);
  const loa = roundTo(rng.range(lo, hi), 0.1);
  const fitLoa = Math.min(loa, hi);
  const beam = roundTo(Math.min(maxBeam, beamForLoa(fitLoa) * rng.range(0.92, 1.05)), 0.05);
  const d: BoatDims = { loa: fitLoa, beam: Math.max(beam, 1.5), color: pick(rng, HULL_COLOURS) };
  if (bowsprit) d.bowsprit = bowsprit;
  if (davits) d.davits = davits;
  return d;
}

// ───────────────────────── Transforms ─────────────────────────

/** Rigid transform: optional mirror in x, then rotate by `quarterTurns` × 90°. */
export interface Transform {
  quarterTurns: number;
  mirror: boolean;
}

export function transformMap(map: MapData, tr: Transform): MapData {
  const ang = (tr.quarterTurns * Math.PI) / 2;
  const P = (p: Vec2): Vec2 => {
    const q = rotate(tr.mirror ? vec(-p.x, p.y) : p, ang);
    // Snap the float noise of exact quarter turns.
    return vec(Math.round(q.x * 1e6) / 1e6, Math.round(q.y * 1e6) / 1e6);
  };
  const H = (h: number): number => (tr.mirror ? Math.PI - h : h) + ang;
  const poly = (pl: Polygon): Polygon => {
    const out = pl.map(P);
    return tr.mirror ? out.reverse() : out;
  };
  const current = (c: CurrentSpec): CurrentSpec => {
    switch (c.kind) {
      case 'uniform':
        return { ...c, velocity: P(c.velocity) };
      case 'river':
        return { ...c, centreline: c.centreline.map(P) };
      case 'composite':
        return { ...c, parts: c.parts.map(current) };
    }
  };
  const berth = (b: Berth): Berth => {
    const out: Berth = { ...b, zone: poly(b.zone), heading: H(b.heading) };
    if (b.side && tr.mirror) out.side = b.side === 'port' ? 'starboard' : 'port';
    if (b.approach) out.approach = { pos: P(b.approach.pos), heading: H(b.approach.heading) };
    return out;
  };
  const boat = (m: MooredBoat): MooredBoat => ({ ...m, pos: P(m.pos), heading: H(m.heading) });
  const a = P(map.bounds.min), b = P(map.bounds.max);
  const wind: WindSpec = { ...map.wind, fromDirection: H(map.wind.fromDirection) };
  if (map.wind.shelters) wind.shelters = map.wind.shelters.map(poly);
  const out: MapData = {
    ...map,
    bounds: { min: vec(Math.min(a.x, b.x), Math.min(a.y, b.y)), max: vec(Math.max(a.x, b.x), Math.max(a.y, b.y)) },
    land: map.land.map(poly),
    quays: map.quays.map(poly),
    pontoons: map.pontoons.map(poly),
    piles: map.piles.map((p) => ({ ...p, pos: P(p.pos) })),
    bollards: map.bollards.map(P),
    berths: map.berths.map(berth),
    mooredBoats: map.mooredBoats.map(boat),
    current: current(map.current),
    wind,
    start: { ...map.start, pos: P(map.start.pos), heading: H(map.start.heading) },
  };
  if (map.buoys) out.buoys = map.buoys.map((p) => ({ ...p, pos: P(p.pos) }));
  return out;
}

/** Rotate/mirror a direction vector the same way as `transformMap`. */
export function transformDir(v: Vec2, tr: Transform): Vec2 {
  return rotate(tr.mirror ? vec(-v.x, v.y) : v, (tr.quarterTurns * Math.PI) / 2);
}

/** Normalise an angle to [0, 2π). */
export const normAngle = (a: number): number => ((a % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
