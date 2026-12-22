// Alongside layouts: river pier (quay on a river bank) and harbour wall (tidal basin).
// Owner: maps stream.
import { DEG, KNOT, lerp, vec } from '../../core/math';
import type { MooredBoat, Polygon } from '../../core/types';
import { PILE_RADIUS, PONTOON_WIDTH, extent, lineUpAlongside } from '../builders';
import type { LineItem } from '../builders';
import { rect } from '../geometry';
import { headingTolerance, normAngle, randInt, roundTo, sampleBoat, widthMargin, wind } from './common';
import type { Built, Ctx } from './common';

/**
 * A row of boats alongside with one free gap of LOA × (1.3–1.5) for the player
 * (plus an occasional too-short decoy gap). Fits within `maxLen` metres.
 */
export function quayLine(c: Ctx, maxLen: number, targetId: string, maxBoatLoa: number): { items: LineItem[]; length: number } {
  const { rng, L, B } = c;
  const gapLen = roundTo(L * (1 + lerp(0.5, 0.3, c.t) + rng.range(0, 0.05)), 0.1);
  const boat = (): LineItem => ({ kind: 'boat', dims: sampleBoat(rng, maxBoatLoa, 9, Math.max(7, 0.6 * L)) });
  const spacer = (): LineItem => ({ kind: 'gap', length: roundTo(rng.range(1.5, 4), 0.1) });
  const seq = (n: number): LineItem[] => {
    const out: LineItem[] = [];
    for (let i = 0; i < n; i++) {
      if (i > 0) out.push(spacer());
      out.push(boat());
    }
    return out;
  };
  // `before` ends and `after` starts with the boats lying right at the gap's edges.
  const before = seq(randInt(rng, 1, 3));
  const after = seq(randInt(rng, 1, 3));
  if (after.length >= 3 && rng.next() < 0.3) after[1] = { kind: 'gap', length: roundTo(0.8 * L, 0.1) }; // decoy: too short
  const berth: LineItem = { kind: 'berth', id: targetId, length: gapLen, width: roundTo(B + widthMargin(c) + 0.6, 0.1), headingTolerance: headingTolerance(c) };
  const len = (items: LineItem[]): number => items.reduce((sum, it) => sum + (it.kind === 'boat' ? extent(it.dims) : it.length), 0);
  const items = (): LineItem[] => [...before, berth, ...after];
  // Drop outer boats until it fits (always keep one boat on each side of the gap).
  while (len(items()) > maxLen && (before.length > 1 || after.length > 1)) {
    if (before.length > 1 && before.length >= after.length) before.splice(0, 2);
    else after.splice(after.length - 2, 2);
  }
  const out = items();
  return { items: out, length: len(out) };
}

// ───────────────────────── River pier ─────────────────────────

/**
 * Local frame: river flows along ±x between banks at y = ±half. Quay on the north
 * bank with boats lying bow upstream; a floating pontoon on piles off the south bank;
 * a short pier upstream of the quay. Wind runs along the valley.
 */
export function buildRiverPier(c: Ctx): Built {
  const { rng, L } = c;
  const half = roundTo((Math.max(7 * L, 70) * rng.range(1, 1.35)) / 2, 1);
  const flow: 1 | -1 = rng.next() < 0.5 ? 1 : -1;
  const upstream = -flow as 1 | -1;
  const line = quayLine(c, 200, 'quay-gap', Math.min(Math.max(1.5 * L, 10), 30));
  const q0 = roundTo(-line.length / 2 + rng.range(-20, 20), 0.1);
  const res = lineUpAlongside({ origin: vec(0, half), along: vec(1, 0), out: vec(0, -1) }, q0, upstream, line.items);
  const q1 = res.endS;
  const target = res.berths[0]!;

  // Short pier upstream of the quay.
  const pierX = upstream > 0 ? q1 + rng.range(20, 40) : q0 - rng.range(20, 40);
  const pierLen = Math.min(0.35 * half, 25);
  const pier = rect(pierX - PONTOON_WIDTH / 2, half - pierLen, pierX + PONTOON_WIDTH / 2, half);

  // Floating pontoon off the south bank with a few boats on its outer face.
  const pyS = -half + 6;
  const pLen = roundTo(rng.range(40, 80), 1);
  const pX0 = roundTo(rng.range(-60, 60) - pLen / 2, 0.1);
  const southBoats: MooredBoat[] = [];
  {
    const items: LineItem[] = [];
    let used = 0;
    while (used < pLen - 6) {
      const d = sampleBoat(rng, Math.min(1.3 * L, 25), 7, 7);
      if (used + extent(d) > pLen) break;
      items.push({ kind: 'boat', dims: d });
      const g = roundTo(rng.range(2, 6), 0.1);
      items.push({ kind: 'gap', length: g });
      used += extent(d) + g;
    }
    southBoats.push(...lineUpAlongside({ origin: vec(0, pyS + PONTOON_WIDTH), along: vec(1, 0), out: vec(0, 1) }, pX0 + 1, upstream, items).mooredBoats);
  }
  const piles = [pX0 + 2, pX0 + pLen / 2, pX0 + pLen - 2].map((px) => ({ pos: vec(px, pyS - PILE_RADIUS - 0.3), radius: PILE_RADIUS }));

  const berthX = (target.zone[0]!.x + target.zone[2]!.x) / 2;
  const startX = berthX + flow * Math.max(5 * L, 70);
  const X = Math.max(Math.abs(startX), Math.abs(q0), Math.abs(q1), Math.abs(pierX), Math.abs(pX0), Math.abs(pX0 + pLen)) + Math.max(3 * L, 40);
  const flowAngle = flow > 0 ? 0 : Math.PI;
  const against = rng.next() < 0.15 + 0.12 * c.difficulty;
  const windFrom = normAngle((against ? flowAngle : flowAngle + Math.PI) + rng.normal() * 20 * DEG);
  const centre = [vec(-X - 60, 0), vec(X + 60, 0)];
  const bollards = [];
  for (let bx = q0 + 2; bx < q1; bx += 8) bollards.push(vec(bx, half + 0.5));
  const shelters: Polygon[] = [rect(q0, half + 8, q0 + rng.range(15, 40), half + 22)];

  return {
    approachDir: vec(0, -1),
    map: {
      id: '', name: '',
      bounds: { min: vec(-X, -half - 15), max: vec(X, half + 15) },
      land: [rect(-X - 300, half, X + 300, half + 300), rect(-X - 300, -half - 300, X + 300, -half)],
      quays: [rect(q0 - 3, half, q1 + 3, half + 4)],
      pontoons: [pier, rect(pX0, pyS, pX0 + pLen, pyS + PONTOON_WIDTH), rect(pX0 + pLen / 2, -half, pX0 + pLen / 2 + 2, pyS)],
      piles,
      bollards,
      berths: res.berths,
      mooredBoats: [...res.mooredBoats, ...southBoats],
      current: {
        kind: 'river',
        centreline: flow > 0 ? centre : centre.reverse(),
        halfWidth: half,
        maxSpeed: (lerp(1.0, 2.4, c.t) + rng.range(0, 0.5)) * KNOT,
      },
      wind: wind(c, windFrom, { shelters }),
      start: { pos: vec(startX, rng.range(-0.2, 0.2) * half), heading: upstream > 0 ? 0 : Math.PI, speed: 0 },
      targetBerthId: target.id,
    },
  };
}

// ───────────────────────── Harbour wall ─────────────────────────

/**
 * Local frame: basin x ∈ [0, W], y ∈ [0, H]. Boats alongside the south wall (target
 * gap) and work boats on the east wall; north mole with the entrance at its east end.
 * Weak tidal set along the wall.
 */
export function buildHarbourWall(c: Ctx): Built {
  const { rng, L } = c;
  const W = roundTo(Math.max(9 * L, 130) * rng.range(1, 1.3), 1);
  const H = roundTo(Math.max(5 * L, 70) * rng.range(1, 1.3), 1);
  const E = roundTo(Math.max(2.5 * L, 30) + rng.range(0, 10), 1);
  const dir: 1 | -1 = rng.next() < 0.5 ? 1 : -1;
  const line = quayLine(c, W - 20, 'wall-gap', Math.min(Math.max(1.4 * L, 10), 28));
  const s0 = roundTo(rng.range(8, Math.max(8, W - 12 - line.length)), 0.1);
  const south = lineUpAlongside({ origin: vec(0, 0), along: vec(1, 0), out: vec(0, 1) }, s0, dir, line.items);
  const target = south.berths[0]!;

  // Work boats on the east wall, kept clear of the entrance.
  const eastItems: LineItem[] = [];
  let used = 8;
  while (used < H - E - 15) {
    const d = sampleBoat(rng, Math.min(1.6 * L, 30), 8, 9);
    if (used + extent(d) > H - E - 10) break;
    const g = roundTo(rng.range(2, 8), 0.1);
    eastItems.push({ kind: 'boat', dims: d }, { kind: 'gap', length: g });
    used += extent(d) + g;
  }
  const east = lineUpAlongside({ origin: vec(W, 0), along: vec(0, 1), out: vec(-1, 0) }, 8, rng.next() < 0.5 ? 1 : -1, eastItems);

  const startY = H + 10 + Math.max(3 * L, 35);
  const far = 400;
  const setDir = rng.next() < 0.5 ? 1 : -1;
  const bollards = [];
  for (let bx = 4; bx < W - 2; bx += 10) bollards.push(vec(bx, -0.5));
  const shelters: Polygon[] = [];
  for (let sx = rng.range(0, 15); sx < W - 20; sx += rng.range(25, 45)) shelters.push(rect(sx, -24, sx + rng.range(10, 20), -7));

  return {
    approachDir: vec(0, 1),
    map: {
      id: '', name: '',
      bounds: { min: vec(-15, -15), max: vec(W + 15, startY + Math.max(2 * L, 25)) },
      land: [rect(-far, -far, W + far, -3), rect(-far, -3, -3, H + 10), rect(W + 3, -3, W + far, H + 10)],
      quays: [rect(-3, -3, W + 3, 0), rect(-3, 0, 0, H), rect(W, 0, W + 3, H + 10), rect(-3, H, W - E, H + 10)],
      pontoons: [],
      piles: [],
      bollards,
      berths: south.berths,
      mooredBoats: [...south.mooredBoats, ...east.mooredBoats],
      current: { kind: 'uniform', velocity: vec(setDir * lerp(0, 0.8, c.t) * rng.range(0.5, 1) * KNOT, 0) },
      wind: wind(c, rng.range(0, 2 * Math.PI), { shelters }),
      start: { pos: vec(W - E / 2, startY), heading: -Math.PI / 2, speed: 0 },
      targetBerthId: target.id,
    },
  };
}
