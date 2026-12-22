// Fuel dock T-head and mooring-buoy field. PLAN.md §5.2 #6, #7. Owner: maps stream.
import { DEG, KNOT, vec } from '../../core/math';
import type { Berth, MapData, MooredBoat } from '../../core/types';
import { BUOY_RADIUS, PONTOON_WIDTH, lineUpAlongside, makeMooredBoat } from '../builders';
import type { Face, LineItem } from '../builders';
import { centroid, frameRect, rect } from '../geometry';

// ───────────────────────── #6 Fuel dock T-head (52 ft) ─────────────────────────

/**
 * Pier running north from the shore with a 28 m T-head. The fuel berth is the outer
 * (north) face, already part-taken by a moored boat: 18.4 m of zone for a 15.8 m boat.
 * Gusty offshore breeze (from the south-southeast) blows you off the dock.
 */
export const fuelDock: MapData = (() => {
  const stemTop = 55;
  const tW = 14; // half length of the T-head
  const tN = stemTop + PONTOON_WIDTH + 0.1;
  const head: Face = { origin: vec(-16, tN), along: vec(1, 0), out: vec(0, 1) };
  const fuel = lineUpAlongside(head, 0, -1, [
    { kind: 'berth', id: 'fuel', length: 19, width: 4.7 + 1.3, headingTolerance: 10 * DEG, berthKind: 'tHead' },
    { kind: 'gap', length: 0.7 },
    { kind: 'boat', dims: { loa: 10.0, beam: 3.5, davits: 0.8, color: '#f4f4f0' } },
  ]);
  const berth = fuel.berths[0]!;
  berth.approach = { pos: vec(centroid(berth.zone).x, tN + 20), heading: Math.PI };

  const stemBoats = (face: Face, dir: 1 | -1, items: LineItem[]): MooredBoat[] => lineUpAlongside(face, 8, dir, items).mooredBoats;
  const east = stemBoats({ origin: vec(1.25, 0), along: vec(0, 1), out: vec(1, 0) }, 1, [
    { kind: 'boat', dims: { loa: 9.5, beam: 3.3, color: '#2f5d50' } }, { kind: 'gap', length: 2 },
    { kind: 'boat', dims: { loa: 11.0, beam: 3.7, bowsprit: 0.8, color: '#e8e4d8' } }, { kind: 'gap', length: 2 },
    { kind: 'boat', dims: { loa: 10.0, beam: 3.4, color: '#8b2a2a' } },
  ]);
  const west = stemBoats({ origin: vec(-1.25, 0), along: vec(0, 1), out: vec(-1, 0) }, -1, [
    { kind: 'boat', dims: { loa: 12.0, beam: 3.9, davits: 0.9, color: '#ffffff' } }, { kind: 'gap', length: 3 },
    { kind: 'boat', dims: { loa: 9.0, beam: 3.2, color: '#1f3b5c' } },
  ]);
  const neighbour = (x: number): MooredBoat[] => [
    ...lineUpAlongside({ origin: vec(x + 1.2, 0), along: vec(0, 1), out: vec(1, 0) }, 6, 1, [
      { kind: 'boat', dims: { loa: 10.5, beam: 3.5 } }, { kind: 'gap', length: 2 }, { kind: 'boat', dims: { loa: 12.5, beam: 4.0, bowsprit: 1.0 } },
    ]).mooredBoats,
    ...lineUpAlongside({ origin: vec(x - 1.2, 0), along: vec(0, 1), out: vec(-1, 0) }, 6, 1, [
      { kind: 'boat', dims: { loa: 9.0, beam: 3.2 } }, { kind: 'gap', length: 2.5 }, { kind: 'boat', dims: { loa: 11.5, beam: 3.8, davits: 0.7 } },
    ]).mooredBoats,
  ];
  return {
    id: 'fuel-dock',
    name: 'Fuel dock T-head',
    description: 'Come alongside the outer face of the fuel dock T-head, ahead of the boat already there. 16 kn gusty offshore breeze.',
    boatId: 'yacht52',
    bounds: { min: vec(-80, -25), max: vec(80, 180) },
    land: [rect(-200, -200, 200, -3)],
    quays: [rect(-80, -3, 80, 0)],
    pontoons: [
      rect(-PONTOON_WIDTH / 2, 0, PONTOON_WIDTH / 2, stemTop),
      rect(-tW, stemTop, tW, stemTop + PONTOON_WIDTH),
      rect(-41.2, 0, -38.8, 45),
      rect(38.8, 0, 41.2, 45),
    ],
    piles: [],
    bollards: [vec(-12, tN - 0.3), vec(-4, tN - 0.3), vec(4, tN - 0.3), vec(12, tN - 0.3)],
    berths: fuel.berths,
    mooredBoats: [...fuel.mooredBoats, ...east, ...west, ...neighbour(-40), ...neighbour(40)],
    current: { kind: 'uniform', velocity: vec(0.2 * KNOT, 0) },
    wind: { fromDirection: 285 * DEG, speed: 16 * KNOT, gustiness: 0.55, shelters: [rect(-10, -16, 6, -6), rect(20, -20, 45, -8)] },
    start: { pos: vec(0, 150), heading: -Math.PI / 2, speed: 0 },
    targetBerthId: berth.id,
    timeLimit: 600,
  };
})();

// ───────────────────────── #7 Mooring buoy field (32 ft) ─────────────────────────

/**
 * 3 × 4 buoy field in a bay. 1.2 kn ebb running west, 12 kn wind from the west
 * (wind against tide): keel boats lie to the tide, bows east. Pick up buoy B3.
 */
export const mooringBuoy: MapData = (() => {
  const L = 9.8, B = 3.3;
  const spacing = 32;
  const lieHeading = 0; // bows east, into the tide
  const pennant = 3;
  const buoys: { pos: ReturnType<typeof vec>; radius: number }[] = [];
  const berths: Berth[] = [];
  const mooredBoats: MooredBoat[] = [];
  const sizes = [11.5, 9.0, 12.5, 10.0, 8.5, 13.0, 9.5, 11.0, 10.5, 12.0, 9.0, 10.0];
  const colours = ['#f4f4f0', '#1f3b5c', '#e8e4d8', '#8b2a2a', '#ffffff', '#2f5d50'];
  const target = 'B3';
  const decoy = 'C1';
  let n = 0;
  ['A', 'B', 'C'].forEach((row, j) => {
    for (let i = 0; i < 4; i++) {
      const id = `${row}${i + 1}`;
      const pos = vec(-48 + i * spacing, j * spacing);
      buoys.push({ pos, radius: BUOY_RADIUS });
      const free = id === target || id === decoy;
      const u = vec(Math.cos(lieHeading), Math.sin(lieHeading));
      const zoneLen = L + 2.7;
      const berth: Berth = {
        id,
        zone: frameRect(pos, u, -0.8 - zoneLen, -0.8, -(B + 2.2) / 2, (B + 2.2) / 2),
        heading: lieHeading,
        headingTolerance: 25 * DEG,
        occupied: !free,
        kind: 'buoy',
        length: zoneLen,
        width: B + 2.2,
      };
      if (id === target) berth.approach = { pos: vec(pos.x - 0.8 - zoneLen / 2 - L / 2 - 2, pos.y), heading: lieHeading };
      berths.push(berth);
      if (!free) {
        const loa = sizes[n % sizes.length]!;
        const bowsprit = n % 5 === 2 ? 1.0 : 0;
        const beam = 0.33 * loa + 0.1;
        mooredBoats.push(makeMooredBoat(vec(pos.x - pennant - bowsprit - loa / 2, pos.y), lieHeading + ((n % 3) - 1) * 4 * DEG, { loa, beam, bowsprit, color: colours[n % colours.length]! }));
      }
      n++;
    }
  });
  return {
    id: 'mooring-buoy',
    name: 'Mooring buoy pickup',
    description: 'Pick up buoy B3 in a 1.2 kn ebb with 12 kn of wind against the tide. Approach up-tide and stop with the bow at the buoy.',
    boatId: 'yacht32',
    bounds: { min: vec(-160, -70), max: vec(100, 100) },
    land: [rect(-300, -200, 300, -55)],
    quays: [rect(-20, -55, 10, -45)],
    pontoons: [],
    piles: [],
    bollards: [],
    buoys,
    berths,
    mooredBoats,
    current: { kind: 'uniform', velocity: vec(-1.2 * KNOT, 0) },
    wind: { fromDirection: Math.PI, speed: 12 * KNOT, gustiness: 0.25 },
    start: { pos: vec(-130, spacing), heading: 0, speed: 0 },
    targetBerthId: target,
    timeLimit: 600,
  };
})();
