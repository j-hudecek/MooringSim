// River pier scenarios (PLAN.md §5.2 #2, #3). Owner: maps stream.
// River flows toward +x (east). Banks at y = ±halfWidth.
import { DEG, KNOT, vec } from '../../core/math';
import type { MapData } from '../../core/types';
import { PILE_RADIUS, PONTOON_WIDTH, lineUpAlongside } from '../builders';
import type { Face } from '../builders';
import { centroid, rect } from '../geometry';

/**
 * #2 River pier, alongside (32 ft). Quay on the north bank, 2.0 kn stream running east.
 * Come up from downstream, ferry-glide in, and fit the 13.7 m gap (LOA + 40 %)
 * between two moored boats, bow upstream.
 */
export const riverPierAlongside: MapData = (() => {
  const half = 45;
  const face: Face = { origin: vec(0, half), along: vec(1, 0), out: vec(0, -1) };
  const line = lineUpAlongside(face, -78, -1, [
    { kind: 'boat', dims: { loa: 12.0, beam: 3.9, color: '#e8e4d8' } },
    { kind: 'gap', length: 2.5 },
    { kind: 'boat', dims: { loa: 10.4, beam: 3.4, bowsprit: 1.2, color: '#2a4d7a' } },
    { kind: 'gap', length: 3 },
    { kind: 'boat', dims: { loa: 13.5, beam: 4.2, davits: 0.9, color: '#f4f4f4' } },
    { kind: 'berth', id: 'quay-gap', length: 9.8 * 1.4, width: 3.3 + 1.3, headingTolerance: 10 * DEG },
    { kind: 'boat', dims: { loa: 11.0, beam: 3.7, color: '#8b2a2a' } },
    { kind: 'gap', length: 2 },
    { kind: 'boat', dims: { loa: 9.2, beam: 3.2, davits: 0.7, color: '#d9d2b0' } },
  ]);
  const berth = line.berths[0]!;
  const c = centroid(berth.zone);
  berth.approach = { pos: vec(c.x, half - 14), heading: Math.PI };
  const quayEnd = line.endS + 4;
  const bollards = [];
  for (let x = -80; x <= quayEnd - 1; x += 8) bollards.push(vec(x, half + 0.5));
  return {
    id: 'river-pier-alongside',
    name: 'River pier: alongside in the stream',
    description: 'Quay on the north bank of a river running east at 2 kn. Come up from downstream and fit between the two moored boats, bow into the stream.',
    boatId: 'yacht32',
    bounds: { min: vec(-250, -60), max: vec(250, 60) },
    land: [rect(-300, half, 300, 120), rect(-300, -120, 300, -half)],
    quays: [rect(-82, half, quayEnd, half + 4)],
    pontoons: [],
    piles: [vec(-30, -half + 5), vec(-27, -half + 5), vec(40, -half + 5), vec(43, -half + 5)].map((pos) => ({ pos, radius: 0.45 })),
    bollards,
    berths: line.berths,
    mooredBoats: line.mooredBoats,
    current: { kind: 'river', centreline: [vec(-320, 0), vec(320, 0)], halfWidth: half, maxSpeed: 2.0 * KNOT },
    wind: { fromDirection: 250 * DEG, speed: 8 * KNOT, gustiness: 0.25, shelters: [rect(-60, half + 8, -20, half + 20)] },
    start: { pos: vec(120, 5), heading: Math.PI, speed: 0 },
    targetBerthId: berth.id,
    timeLimit: 600,
  };
})();

/**
 * #3 River pier, downstream approach (52 ft). Start upstream running with a 1.8 kn
 * stream, 15 kn wind against the current. Turn in the stream, then berth bow
 * upstream on the outer face of a floating pontoon off the south bank.
 */
export const riverDownstream: MapData = (() => {
  const half = 60;
  const py = -half + 9.6; // pontoon south edge (9.6 m off the bank)
  const pontoon = rect(-40, py, 60, py + PONTOON_WIDTH);
  const gangway = rect(5, -half, 7.2, py);
  const face: Face = { origin: vec(0, py + PONTOON_WIDTH), along: vec(1, 0), out: vec(0, 1) };
  const line = lineUpAlongside(face, -39, -1, [
    { kind: 'boat', dims: { loa: 14.0, beam: 4.4, color: '#f2efe6' } },
    { kind: 'gap', length: 3 },
    { kind: 'berth', id: 'pontoon-gap', length: 15.8 * 1.4, width: 4.7 + 1.3, headingTolerance: 10 * DEG },
    { kind: 'boat', dims: { loa: 12.0, beam: 3.9, bowsprit: 1.0, color: '#1f3b5c' } },
    { kind: 'gap', length: 2.5 },
    { kind: 'boat', dims: { loa: 18.0, beam: 5.2, davits: 1.0, color: '#ffffff' } },
    { kind: 'gap', length: 2 },
    { kind: 'boat', dims: { loa: 11.0, beam: 3.7, color: '#6b7f3a' } },
  ]);
  const berth = line.berths[0]!;
  const c = centroid(berth.zone);
  berth.approach = { pos: vec(c.x, py + PONTOON_WIDTH + 20), heading: Math.PI };
  const piles = [-38, -15, 15, 38, 58].map((x) => ({ pos: vec(x, py - PILE_RADIUS - 0.2), radius: PILE_RADIUS }));
  return {
    id: 'river-downstream',
    name: 'River pier: downstream approach',
    description: 'Running down a 1.8 kn river with 15 kn of wind against the stream. Turn in the channel and come alongside the pontoon bow upstream.',
    boatId: 'yacht52',
    bounds: { min: vec(-260, -75), max: vec(200, 75) },
    land: [rect(-320, half, 320, 140), rect(-320, -140, 320, -half)],
    quays: [rect(-120, half, -40, half + 3)],
    pontoons: [pontoon, gangway],
    piles,
    bollards: [-35, -20, -5, 10, 25, 40, 55].map((x) => vec(x, py + PONTOON_WIDTH - 0.3)),
    berths: line.berths,
    mooredBoats: line.mooredBoats,
    current: { kind: 'river', centreline: [vec(-340, 0), vec(340, 0)], halfWidth: half, maxSpeed: 1.8 * KNOT },
    wind: { fromDirection: 0, speed: 15 * KNOT, gustiness: 0.3 },
    start: { pos: vec(-220, 15), heading: 0, speed: 0 },
    targetBerthId: berth.id,
    timeLimit: 900,
  };
})();

