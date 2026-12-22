// Fuel dock T-head and mooring-buoy field layouts. Owner: maps stream.
import { DEG, KNOT, clamp, lerp, vec } from '../../core/math';
import type { Vec2 } from '../../core/math';
import type { Berth, MooredBoat, Polygon } from '../../core/types';
import { BUOY_RADIUS, PONTOON_WIDTH, extent, lineUpAlongside, makeMooredBoat } from '../builders';
import type { LineItem } from '../builders';
import { angleOf, frameRect, rect, unit } from '../geometry';
import { headingTolerance, lengthMargin, normAngle, randInt, roundTo, sampleBoat, widthMargin, wind } from './common';
import type { Built, Ctx } from './common';

/** Boats nose-to-tail with random gaps, filling at most `budget` metres. */
function fillLine(c: Ctx, budget: number, maxExtent: number, maxBeam: number, minLoa: number): LineItem[] {
  const items: LineItem[] = [];
  let used = 0;
  for (;;) {
    const d = sampleBoat(c.rng, maxExtent, maxBeam, minLoa);
    if (used + extent(d) > budget) break;
    const g = roundTo(c.rng.range(1.5, 4), 0.1);
    items.push({ kind: 'boat', dims: d }, { kind: 'gap', length: g });
    used += extent(d) + g;
  }
  return items;
}

// ───────────────────────── Fuel dock ─────────────────────────

/**
 * Local frame: shore along y = 0 (land south). Stem pier north to a T-head; the fuel
 * berth is the outer (north) face, often shared with a moored boat. Neighbouring piers
 * either side. Gusty offshore breeze (from the south) blows boats off the dock.
 */
export function buildFuelDock(c: Ctx): Built {
  const { rng, L, B } = c;
  const P = roundTo(Math.max(3 * L, 40) * rng.range(1, 1.3), 1);
  const zoneLen = roundTo(L + 0.8 * lengthMargin(c) + 0.6, 0.1);
  const occupant = rng.next() < 0.7 ? sampleBoat(rng, Math.min(1.1 * L, 18), 6, 7) : null;
  const Th = roundTo(zoneLen + (occupant ? extent(occupant) + 0.7 : 0) - 1, 0.1);
  const tN = P + PONTOON_WIDTH;
  const bowDir: 1 | -1 = rng.next() < 0.5 ? 1 : -1;
  const berthItem: LineItem = { kind: 'berth', id: 'fuel', length: zoneLen, width: roundTo(B + widthMargin(c) + 0.6, 0.1), headingTolerance: headingTolerance(c), berthKind: 'tHead' };
  const items: LineItem[] = occupant
    ? rng.next() < 0.5
      ? [berthItem, { kind: 'gap', length: 0.7 }, { kind: 'boat', dims: occupant }]
      : [{ kind: 'boat', dims: occupant }, { kind: 'gap', length: 0.7 }, berthItem]
    : [berthItem];
  const head = lineUpAlongside({ origin: vec(0, tN + 0.1), along: vec(1, 0), out: vec(0, 1) }, -Th / 2 - 0.5, bowDir, items);
  const target = head.berths[0]!;

  const along = (x: number, out: 1 | -1, y0: number, budget: number): MooredBoat[] =>
    lineUpAlongside({ origin: vec(x, 0), along: vec(0, 1), out: vec(out, 0) }, y0, rng.next() < 0.5 ? 1 : -1, fillLine(c, budget, Math.min(1.2 * L, 20), 6, 7)).mooredBoats;
  const stemBoats = [...along(PONTOON_WIDTH / 2, 1, 6, P - 7), ...along(-PONTOON_WIDTH / 2, -1, 6, P - 7)];
  const S = roundTo(Th / 2 + Math.max(2.2 * L, 30) * rng.range(1, 1.2), 0.5);
  const nP = roundTo(0.8 * P, 1);
  const neighbourBoats = [S, -S].flatMap((x) => [...along(x + 1.2, 1, 5, nP - 6), ...along(x - 1.2, -1, 5, nP - 6)]);

  const startY = tN + Math.max(4 * L, 60);
  const windFrom = normAngle(-Math.PI / 2 + clamp(rng.normal() * 25, -45, 45) * DEG);
  const shelters: Polygon[] = [rect(-12, -18, 6, -6), rect(S - 10, -22, S + 12, -8)];
  return {
    approachDir: vec(0, 1),
    map: {
      id: '', name: '',
      bounds: { min: vec(-S - 15, -15), max: vec(S + 15, startY + Math.max(2 * L, 25)) },
      land: [rect(-S - 400, -400, S + 400, -3)],
      quays: [rect(-S - 15, -3, S + 15, 0)],
      pontoons: [
        rect(-PONTOON_WIDTH / 2, 0, PONTOON_WIDTH / 2, P),
        rect(-Th / 2, P, Th / 2, tN),
        rect(S - 1.2, 0, S + 1.2, nP),
        rect(-S - 1.2, 0, -S + 1.2, nP),
      ],
      piles: [],
      bollards: [vec(-Th / 2 + 1, tN - 0.3), vec(0, tN - 0.3), vec(Th / 2 - 1, tN - 0.3)],
      berths: head.berths,
      mooredBoats: [...head.mooredBoats, ...stemBoats, ...neighbourBoats],
      current: { kind: 'uniform', velocity: vec((rng.next() < 0.5 ? -1 : 1) * lerp(0, 0.6, c.t) * rng.range(0.3, 1) * KNOT, 0) },
      wind: wind(c, windFrom, { base: 0.3, shelters }),
      start: { pos: vec(rng.range(-20, 20), startY), heading: -Math.PI / 2, speed: 0 },
      targetBerthId: target.id,
    },
  };
}

// ───────────────────────── Buoy field ─────────────────────────

/**
 * Local frame: shore along y = 0 (land south), buoy grid offshore. Tidal stream
 * along the shore; at higher difficulty the wind blows against the tide. Moored
 * boats lie to the combined wind/tide (keel boats: tide dominates).
 */
export function buildBuoyField(c: Ctx): Built {
  const { rng, L, B } = c;
  const flow: 1 | -1 = rng.next() < 0.5 ? 1 : -1;
  const flowAngle = (flow > 0 ? 0 : Math.PI) + rng.normal() * 8 * DEG;
  const curSpeed = (lerp(0.3, 1.5, c.t) + rng.range(0, 0.4)) * KNOT;
  const current = vec(Math.cos(flowAngle) * curSpeed, Math.sin(flowAngle) * curSpeed);
  const against = rng.next() < 0.2 + 0.12 * c.difficulty;
  const windFrom = normAngle(against ? flowAngle + rng.normal() * 25 * DEG : rng.range(0, 2 * Math.PI));
  const w = wind(c, windFrom);
  const air = vec(-Math.cos(w.fromDirection) * w.speed, -Math.sin(w.fromDirection) * w.speed);
  // Drag-weighted lie: ~1 kn of tide outweighs ~15 kn of wind on a keel boat.
  const cs = Math.hypot(current.x, current.y), as = Math.hypot(air.x, air.y);
  const push = vec(current.x * cs * 300 + air.x * as, current.y * cs * 300 + air.y * as);
  const lie = Math.hypot(push.x, push.y) > 1e-6 ? angleOf(vec(-push.x, -push.y)) : flowAngle + Math.PI;
  const hdir = unit(lie);

  const Lmax = Math.min(1.3 * L, 30);
  const S = roundTo((2.4 * Lmax + 10) * rng.range(1, 1.15), 1);
  const rows = randInt(rng, 2, 4), cols = randInt(rng, 3, 5);
  const Y0 = roundTo(Math.max(3 * L, Lmax + 20), 1);
  const x0 = -((cols - 1) * S) / 2;
  const target = `${String.fromCharCode(65 + randInt(rng, 0, rows - 1))}${randInt(rng, 1, cols)}`;
  const buoys: { pos: Vec2; radius: number }[] = [];
  const berths: Berth[] = [];
  const mooredBoats: MooredBoat[] = [];
  const zoneLen = roundTo(L + lengthMargin(c) + 1.5, 0.1);
  const zoneW = roundTo(B + 2 * widthMargin(c), 0.1);
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const id = `${String.fromCharCode(65 + j)}${i + 1}`;
    const pos = vec(roundTo(x0 + i * S, 0.1), Y0 + j * S);
    buoys.push({ pos, radius: BUOY_RADIUS });
    const free = id === target || rng.next() < 0.1;
    berths.push({
      id,
      zone: frameRect(pos, hdir, -0.8 - zoneLen, -0.8, -zoneW / 2, zoneW / 2),
      heading: lie,
      headingTolerance: lerp(35, 20, c.t) * DEG,
      occupied: !free,
      kind: 'buoy',
      length: zoneLen,
      width: zoneW,
    });
    if (!free) {
      const d = sampleBoat(rng, Lmax, 8, Math.max(7, 0.6 * L));
      const pennant = 2 + 0.1 * d.loa;
      const off = pennant + (d.bowsprit ?? 0) + d.loa / 2;
      mooredBoats.push(makeMooredBoat(vec(pos.x - hdir.x * off, pos.y - hdir.y * off), lie + rng.normal() * 5 * DEG, d));
    }
  }
  const fieldW = (cols - 1) * S;
  const startX = flow * (fieldW / 2 + 3 * L + 30); // downstream, so the approach is up-tide
  const yc = Y0 + ((rows - 1) * S) / 2;
  const xMax = fieldW / 2 + 3 * L + 30 + Math.max(2 * L, 25);
  return {
    approachDir: vec(-hdir.x, -hdir.y),
    map: {
      id: '', name: '',
      bounds: { min: vec(-xMax, -15), max: vec(xMax, Y0 + (rows - 1) * S + S) },
      land: [rect(-xMax - 400, -400, xMax + 400, -3)],
      quays: [rect(-15, -3, 15, 0), rect(-1.5, 0, 1.5, 12)],
      pontoons: [],
      piles: [],
      bollards: [],
      buoys,
      berths,
      mooredBoats,
      current: { kind: 'uniform', velocity: current },
      wind: w,
      start: { pos: vec(startX, yc), heading: flow > 0 ? Math.PI : 0, speed: 0 },
      targetBerthId: target,
    },
  };
}
