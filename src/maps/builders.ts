// Layout building blocks shared by handmade maps and the generator. Owner: maps stream.
import { add, dot, rotate, scale, vec } from '../core/math';
import type { Vec2 } from '../core/math';
import type { Berth, BerthKind, MooredBoat, Polygon } from '../core/types';
import { angleOf, GENERIC_BASE_LOA, signedArea } from './geometry';

/** Typical pontoon/finger dimensions (m). */
export const PONTOON_WIDTH = 2.4;
export const PILE_RADIUS = 0.3;
export const BUOY_RADIUS = 0.45;
/** Hull-to-structure gap taken by fenders, m. */
export const FENDER_GAP = 0.4;

export interface BoatDims {
  loa: number;
  beam: number;
  bowsprit?: number;
  davits?: number;
  color?: string;
}

/** Overall length including bowsprit and davits. */
export const extent = (d: BoatDims): number => d.loa + (d.bowsprit ?? 0) + (d.davits ?? 0);

export function makeMooredBoat(pos: Vec2, heading: number, d: BoatDims): MooredBoat {
  const b: MooredBoat = { hull: 'generic', scale: d.loa / GENERIC_BASE_LOA, pos, heading, loa: d.loa, beam: d.beam };
  if (d.bowsprit) b.bowsprit = d.bowsprit;
  if (d.davits) b.davits = d.davits;
  if (d.color) b.color = d.color;
  return b;
}

/**
 * A straight structure edge. `along` runs along the edge, `out` points into the water.
 * Coordinates on a face: s along, t out.
 */
export interface Face {
  origin: Vec2;
  along: Vec2;
  out: Vec2;
}

export const facePoint = (f: Face, s: number, t: number): Vec2 => add(f.origin, add(scale(f.along, s), scale(f.out, t)));

/** Rectangle in face coordinates, returned CCW. */
export function faceRect(f: Face, s0: number, s1: number, t0: number, t1: number): Polygon {
  const poly = [facePoint(f, s0, t0), facePoint(f, s1, t0), facePoint(f, s1, t1), facePoint(f, s0, t1)];
  return signedArea(poly) < 0 ? poly.reverse() : poly;
}

/** Which side of a boat with `heading` faces the structure behind `out`. */
export function sideTowards(heading: number, towards: Vec2): 'port' | 'starboard' {
  const port = rotate(vec(1, 0), heading + Math.PI / 2);
  return dot(port, towards) > 0 ? 'port' : 'starboard';
}

export type LineItem =
  | { kind: 'boat'; dims: BoatDims }
  | { kind: 'gap'; length: number }
  | { kind: 'berth'; id: string; length: number; width: number; headingTolerance: number; berthKind?: BerthKind };

export interface LineUpResult {
  mooredBoats: MooredBoat[];
  berths: Berth[];
  /** s coordinate after the last item. */
  endS: number;
}

/**
 * Lay boats, gaps and free berths nose-to-tail alongside a face, starting at `startS`.
 * `bowDir` = +1: bows point along +face.along; -1: bows point along -face.along.
 * A free berth's zone is inset 0.3 m from its neighbours and spans 0.2..0.2+width off the face.
 */
export function lineUpAlongside(face: Face, startS: number, bowDir: 1 | -1, items: LineItem[]): LineUpResult {
  const heading = angleOf(scale(face.along, bowDir));
  const towardsFace = scale(face.out, -1);
  const mooredBoats: MooredBoat[] = [];
  const berths: Berth[] = [];
  let s = startS;
  for (const it of items) {
    if (it.kind === 'gap') {
      s += it.length;
    } else if (it.kind === 'boat') {
      const d = it.dims;
      const lead = bowDir > 0 ? d.davits ?? 0 : d.bowsprit ?? 0; // extremity at low s
      const c = s + lead + d.loa / 2;
      mooredBoats.push(makeMooredBoat(facePoint(face, c, FENDER_GAP + d.beam / 2), heading, d));
      s += extent(d);
    } else {
      berths.push({
        id: it.id,
        zone: faceRect(face, s + 0.3, s + it.length - 0.3, 0.2, 0.2 + it.width),
        heading,
        headingTolerance: it.headingTolerance,
        side: sideTowards(heading, towardsFace),
        occupied: false,
        kind: it.berthKind ?? 'alongside',
        length: it.length - 0.6,
        width: it.width,
      });
      s += it.length;
    }
  }
  return { mooredBoats, berths, endS: s };
}

export interface FingerSlot {
  id: string;
  face: Face;
  /** Slot interior along the spine (between finger edge and slot boundary). */
  s0: number;
  s1: number;
  /** -1: finger at s0 side; +1: finger at s1 side. */
  fingerSide: -1 | 1;
  berthLength: number;
  /** Free berth for this slot (bows-in when `sternIn` is false). */
  berth(sternIn: boolean, headingTolerance: number): Berth;
  /** Moored boat lying in this slot. */
  place(d: BoatDims, sternIn: boolean): MooredBoat;
}

export interface FingerRowSpec {
  idPrefix: string;
  /** Spine edge: `along` = direction slots advance, `out` = into the berths. */
  face: Face;
  startS: number;
  /** Number of double slots (two boats between consecutive fingers). */
  pairs: number;
  /** Width per boat slot, m. */
  slotWidth: number;
  berthLength: number;
  fingerLength: number;
  fingerWidth: number;
}

export interface FingerRow {
  pontoons: Polygon[];
  slots: FingerSlot[];
  bollards: Vec2[];
  endS: number;
}

/** Row of finger pontoons off a spine: [finger][slot][slot][finger][slot][slot]...[finger]. */
export function buildFingerRow(spec: FingerRowSpec): FingerRow {
  const { face, slotWidth: W, berthLength: Lb, fingerLength: Lf, fingerWidth: fw } = spec;
  const pontoons: Polygon[] = [];
  const slots: FingerSlot[] = [];
  const bollards: Vec2[] = [];
  let s = spec.startS;
  const finger = (at: number): void => {
    pontoons.push(faceRect(face, at, at + fw, 0, Lf));
    bollards.push(facePoint(face, at + fw / 2, Lf - 0.3));
  };
  const makeSlot = (id: string, s0: number, s1: number, fingerSide: -1 | 1): FingerSlot => ({
    id, face, s0, s1, fingerSide, berthLength: Lb,
    berth: (sternIn, headingTolerance) => {
      const heading = angleOf(scale(face.out, sternIn ? 1 : -1));
      return {
        id,
        zone: faceRect(face, s0 + 0.15, s1 - 0.15, 0.3, Lb),
        heading,
        headingTolerance,
        side: sideTowards(heading, scale(face.along, fingerSide)),
        occupied: false,
        kind: 'finger',
        length: Lb - 0.3,
        width: s1 - s0 - 0.3,
      };
    },
    place: (d, sternIn) => {
      const across = fingerSide < 0 ? s0 + FENDER_GAP + d.beam / 2 : s1 - FENDER_GAP - d.beam / 2;
      const inner = sternIn ? d.davits ?? 0 : d.bowsprit ?? 0;
      const t = 0.5 + inner + d.loa / 2;
      return makeMooredBoat(facePoint(face, across, t), angleOf(scale(face.out, sternIn ? 1 : -1)), d);
    },
  });
  for (let p = 0; p < spec.pairs; p++) {
    finger(s);
    const a0 = s + fw;
    slots.push(makeSlot(`${spec.idPrefix}${2 * p + 1}`, a0, a0 + W, -1));
    slots.push(makeSlot(`${spec.idPrefix}${2 * p + 2}`, a0 + W, a0 + 2 * W, 1));
    s = a0 + 2 * W;
  }
  finger(s);
  return { pontoons, slots, bollards, endS: s + fw };
}

/** Finger width for a berth length (m): longer fingers are wider. */
export const fingerWidthFor = (berthLength: number): number => (berthLength <= 13 ? 1.0 : berthLength <= 19 ? 1.3 : 1.6);
/** Finger length for a berth length: typically ~75-85 % of the berth. */
export const fingerLengthFor = (berthLength: number): number => Math.round(berthLength * 0.8 * 2) / 2;
