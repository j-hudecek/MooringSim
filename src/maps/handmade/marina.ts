// Marina scenarios: finger berth (bows-in / stern-in) and box berth between piles.
// PLAN.md §5.2 #4, #5. Owner: maps stream.
import { DEG, KNOT, vec } from '../../core/math';
import type { Vec2 } from '../../core/math';
import type { Berth, MapData, MooredBoat, Polygon } from '../../core/types';
import { createRng } from '../../core/rng';
import { PILE_RADIUS, PONTOON_WIDTH, buildFingerRow, facePoint, makeMooredBoat } from '../builders';
import type { BoatDims } from '../builders';
import { beamForLoa, rect } from '../geometry';

const HULL_COLOURS = ['#f4f4f0', '#e8e4d8', '#1f3b5c', '#8b2a2a', '#2f5d50', '#d9d2b0', '#ffffff', '#3a3a3a'];

/** Deterministic neighbour boats for handmade maps (fixed seed, so the map never changes). */
function neighbourDims(seed: number, maxExtent: number, maxBeam: number, minLoa: number) {
  const rng = createRng(seed);
  return (): BoatDims => {
    const bowsprit = rng.next() < 0.2 ? 0.6 + rng.next() * 0.8 : 0;
    const davits = rng.next() < 0.2 ? 0.6 + rng.next() * 0.5 : 0;
    const loa = Math.max(minLoa, Math.min(maxExtent - bowsprit - davits, minLoa + rng.next() * (maxExtent - minLoa)));
    const beam = Math.min(maxBeam, beamForLoa(loa) * (0.92 + rng.next() * 0.12));
    return { loa, beam, bowsprit, davits, color: HULL_COLOURS[Math.floor(rng.next() * HULL_COLOURS.length)]! };
  };
}

// ───────────────────────── #4 Finger berth (32 ft) ─────────────────────────
// Two spines running east from the west shore; fingers north and south of each.
// The fairway between spine A's north row and spine B's south row is 1.5 × LOA
// (14.7 m) measured between berth ends. Wind from the west: on the beam in the berth.

const LOA32 = 9.8;
const FAIRWAY = 1.5 * LOA32;
const BERTH_LEN = 11;
const SLOT_W = 4.3;
const FINGER_LEN = 9;
const FINGER_W = 1.0;
const X0 = -60; // west shore

function fingerMarina(sternIn: boolean): MapData {
  const aS = -PONTOON_WIDTH / 2, aN = PONTOON_WIDTH / 2;
  const bS = aN + BERTH_LEN + FAIRWAY + BERTH_LEN;
  const bN = bS + PONTOON_WIDTH;
  const breakwaterY = bN + BERTH_LEN + FAIRWAY;
  const shoreY = aS - BERTH_LEN - FAIRWAY;
  const spineEnd = 40;
  const rows = [
    { prefix: 'A-N', y: aN, out: vec(0, 1) },
    { prefix: 'A-S', y: aS, out: vec(0, -1) },
    { prefix: 'B-S', y: bS, out: vec(0, -1) },
    { prefix: 'B-N', y: bN, out: vec(0, 1) },
  ].map((r) =>
    buildFingerRow({
      idPrefix: r.prefix, face: { origin: vec(X0 + 2, r.y), along: vec(1, 0), out: r.out },
      startS: 0, pairs: 9, slotWidth: SLOT_W, berthLength: BERTH_LEN, fingerLength: FINGER_LEN, fingerWidth: FINGER_W,
    }),
  );
  const target = 'A-N7';
  const decoys = new Set(['A-N12', 'B-S3']);
  const next = neighbourDims(4, BERTH_LEN - 0.7, SLOT_W - 0.85, 8.2);
  const pick = createRng(5);
  const berths: Berth[] = [];
  const mooredBoats: MooredBoat[] = [];
  for (const row of rows) for (const slot of row.slots) {
    const b = slot.berth(slot.id === target ? sternIn : false, slot.id === target ? 8 * DEG : 12 * DEG);
    const free = slot.id === target || decoys.has(slot.id);
    b.occupied = !free;
    if (slot.id === target) b.approach = { pos: facePoint(slot.face, (slot.s0 + slot.s1) / 2, BERTH_LEN + FAIRWAY / 2), heading: Math.PI };
    berths.push(b);
    if (!free) mooredBoats.push(slot.place(next(), pick.next() < 0.3));
  }
  const pontoons: Polygon[] = [rect(X0, aS, spineEnd, aN), rect(X0, bS, spineEnd, bN), ...rows.flatMap((r) => r.pontoons)];
  return {
    id: sternIn ? 'marina-finger-stern-in' : 'marina-finger-bows-in',
    name: sternIn ? 'Marina: finger berth, stern-in' : 'Marina: finger berth, bows-in',
    description: sternIn
      ? 'Reverse into berth A-N7 off a 1.5 × LOA fairway with 14 kn on the beam. Use (and discover) the prop walk.'
      : 'Turn out of a 1.5 × LOA fairway into berth A-N7, bows-in, with 14 kn of crosswind on the beam.',
    boatId: 'yacht32',
    bounds: { min: vec(-90, shoreY - 8), max: vec(180, breakwaterY + 45) },
    land: [rect(-200, -200, X0 - 3, 300), rect(-200, -200, 260, shoreY - 3)],
    // West shore wall, south shore quay, breakwater along the north side of the basin.
    quays: [rect(X0 - 3, shoreY, X0, breakwaterY), rect(X0 - 3, shoreY - 3, 180, shoreY), rect(-90, breakwaterY, 70, breakwaterY + 8)],
    pontoons,
    piles: [],
    bollards: rows.flatMap((r) => r.bollards),
    berths,
    mooredBoats,
    current: { kind: 'uniform', velocity: vec(0, 0) },
    wind: { fromDirection: Math.PI, speed: 14 * KNOT, gustiness: 0.3, shelters: [rect(-85, 10, -66, 30)] },
    start: { pos: vec(140, aN + BERTH_LEN + FAIRWAY / 2), heading: Math.PI, speed: 0 },
    targetBerthId: target,
    timeLimit: 600,
  };
}

export const marinaFingerBowsIn = fingerMarina(false);
export const marinaFingerSternIn = fingerMarina(true);

// ───────────────────────── #5 Box berth between piles (32 ft) ─────────────────────────
// Bows-in to the pontoon between two piles; lasso the windward (west) pile on the way in.

export const marinaBoxBerth: MapData = (() => {
  const L = 9.8;
  const boxLen = 11;
  const boxW = 4.4;
  const fairway = 1.6 * L;
  const a = { s: -PONTOON_WIDTH / 2, n: PONTOON_WIDTH / 2 };
  const pilesA = a.n + boxLen; // pile line of row A (north of spine A)
  const pilesB = pilesA + fairway;
  const bS = pilesB + boxLen;
  const bN = bS + PONTOON_WIDTH;
  const nBoxes = 18;
  const xStart = X0 + 2;
  const piles: { pos: Vec2; radius: number }[] = [];
  const berths: Berth[] = [];
  const mooredBoats: MooredBoat[] = [];
  const next = neighbourDims(11, 11.4, boxW - 2 * PILE_RADIUS - 0.5, 8.4);
  const target = 'A9';
  const decoys = new Set(['A15', 'B4']);
  const rows: { prefix: string; pontoonY: number; pileY: number; dir: 1 | -1 }[] = [
    { prefix: 'A', pontoonY: a.n, pileY: pilesA, dir: 1 },
    { prefix: 'B', pontoonY: bS, pileY: pilesB, dir: -1 },
  ];
  for (const r of rows) {
    for (let k = 0; k <= nBoxes; k++) piles.push({ pos: vec(xStart + k * boxW, r.pileY), radius: PILE_RADIUS });
    for (let k = 0; k < nBoxes; k++) {
      const id = `${r.prefix}${k + 1}`;
      const x0 = xStart + k * boxW + PILE_RADIUS + 0.15;
      const x1 = xStart + (k + 1) * boxW - PILE_RADIUS - 0.15;
      const y0 = r.pontoonY + r.dir * 0.3;
      const y1 = r.pileY + r.dir * 0.5;
      const heading = r.dir > 0 ? -Math.PI / 2 : Math.PI / 2; // bows to the pontoon
      const free = id === target || decoys.has(id);
      const berth: Berth = {
        id, zone: rect(x0, y0, x1, y1), heading, headingTolerance: 10 * DEG, occupied: !free,
        kind: 'box', length: Math.abs(y1 - y0), width: x1 - x0,
      };
      if (id === target) berth.approach = { pos: vec((x0 + x1) / 2, pilesA + fairway / 2), heading: -Math.PI / 2 };
      berths.push(berth);
      if (!free) {
        const d = next();
        const yBow = r.pontoonY + r.dir * (0.5 + (d.bowsprit ?? 0));
        mooredBoats.push(makeMooredBoat(vec((x0 + x1) / 2, yBow + r.dir * (d.loa / 2)), heading, d));
      }
    }
  }
  const spineEnd = xStart + nBoxes * boxW + 3;
  const breakwaterY = bN + 14;
  const shoreY = a.s - 14;
  return {
    id: 'marina-box-berth',
    name: 'Marina: box berth between piles',
    description: 'Bows-in between two piles to the pontoon (box A9). 12 kn from the west: lasso the windward pile as you pass it.',
    boatId: 'yacht32',
    bounds: { min: vec(-90, shoreY - 8), max: vec(170, breakwaterY + 45) },
    land: [rect(-200, -200, X0 - 3, 300), rect(-200, -200, 260, shoreY - 3)],
    quays: [rect(X0 - 3, shoreY, X0, breakwaterY), rect(X0 - 3, shoreY - 3, 170, shoreY), rect(-90, breakwaterY, 60, breakwaterY + 8)],
    pontoons: [rect(X0, a.s, spineEnd, a.n), rect(X0, bS, spineEnd, bN)],
    piles,
    bollards: [],
    berths,
    mooredBoats,
    current: { kind: 'uniform', velocity: vec(0, 0) },
    wind: { fromDirection: Math.PI, speed: 12 * KNOT, gustiness: 0.25 },
    start: { pos: vec(130, pilesA + fairway / 2), heading: Math.PI, speed: 0 },
    targetBerthId: target,
    timeLimit: 600,
  };
})();
