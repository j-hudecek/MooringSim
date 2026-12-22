// Marina layout grammar: shore quay → spines (north) with finger rows both sides →
// fairways ≥ k·LOA between rows → main channel → breakwater with entrance.
// Local frame: shore along y = 0 (land south), basin to the north. Owner: maps stream.
import { lerp, vec } from '../../core/math';
import type { Berth, MooredBoat, Polygon } from '../../core/types';
import { PONTOON_WIDTH, buildFingerRow, facePoint, fingerLengthFor, fingerWidthFor } from '../builders';
import type { FingerRow } from '../builders';
import { beamForLoa, rect } from '../geometry';
import { ceilTo, headingTolerance, lengthMargin, randInt, roundTo, sampleBoat, widthMargin, wind } from './common';
import type { Built, Ctx } from './common';

interface RowClass {
  len: number;
  /** Slot width per boat. */
  w: number;
}

export function buildMarina(c: Ctx): Built {
  const { rng, L, B } = c;
  const k = lerp(1.9, 1.5, c.t) + rng.range(0, 0.1);
  const targetClass: RowClass = {
    len: ceilTo(L + lengthMargin(c) + rng.range(0, 0.4), 0.5),
    w: roundTo(B + widthMargin(c) + 0.3 + rng.range(0, 0.25), 0.05),
  };
  const randomClass = (): RowClass => {
    const len = roundTo(Math.min(30, Math.max(8, L * rng.range(0.75, 1.3))), 0.5);
    return { len, w: roundTo(beamForLoa(len) + 1.0 + rng.range(0, 0.3), 0.05) };
  };
  const nSpines = L > 18 ? 2 : randInt(rng, 2, 3);
  const nRows = nSpines * 2;
  const targetRow = randInt(rng, 0, nRows - 1);
  const classes: RowClass[] = Array.from({ length: nRows }, (_, i) => (i === targetRow ? targetClass : randomClass()));
  const fairway = (a: RowClass, b?: RowClass): number => roundTo(k * Math.max(L, 0.85 * Math.max(a.len, b?.len ?? 0)), 0.5);

  // x layout, west → east.
  const spines: { xW: number; xE: number; pairs: number }[] = [];
  const fairways: number[] = []; // fairway in front of each row
  let x = 0;
  for (let i = 0; i < nSpines; i++) {
    const w = classes[2 * i]!, e = classes[2 * i + 1]!;
    if (i === 0) {
      const f = fairway(w);
      fairways[0] = f;
      x += f;
    }
    x += w.len;
    const xW = x;
    x += PONTOON_WIDTH;
    spines.push({ xW, xE: x, pairs: randInt(rng, 3, 6) });
    x += e.len;
    const next = classes[2 * i + 2];
    const f = fairway(e, next);
    fairways[2 * i + 1] = f;
    if (next) fairways[2 * i + 2] = f;
    x += f;
  }
  const eastWall = x;

  // Rows.
  const rows: { row: FingerRow; cls: RowClass; out: number }[] = [];
  let spineTop = 0;
  spines.forEach((sp, i) => {
    for (const side of [0, 1] as const) {
      const cls = classes[2 * i + side]!;
      const fw = fingerWidthFor(cls.len);
      const out = side === 0 ? -1 : 1;
      const row = buildFingerRow({
        idPrefix: `${String.fromCharCode(65 + i)}${side === 0 ? 'W' : 'E'}`,
        face: { origin: vec(side === 0 ? sp.xW : sp.xE, 0), along: vec(0, 1), out: vec(out, 0) },
        startS: 4, pairs: sp.pairs, slotWidth: cls.w, berthLength: cls.len, fingerLength: fingerLengthFor(cls.len), fingerWidth: fw,
      });
      spineTop = Math.max(spineTop, row.endS + 2);
      rows.push({ row, cls, out });
    }
  });

  // Occupancy + target.
  const tRow = rows[targetRow]!;
  // Not right at the shore end of the fairway: the approach needs a full clearance disk.
  const reachable = tRow.row.slots.filter((s) => (s.s0 + s.s1) / 2 >= 0.6 * L + 4);
  const pool = reachable.length ? reachable : tRow.row.slots;
  const tSlot = pool[randInt(rng, 0, pool.length - 1)]!;
  const sternIn = rng.next() < (c.difficulty - 1) / 5;
  const berths: Berth[] = [];
  const mooredBoats: MooredBoat[] = [];
  rows.forEach(({ row, cls }) => {
    for (const slot of row.slots) {
      const isTarget = slot === tSlot;
      const b = slot.berth(isTarget ? sternIn : false, isTarget ? headingTolerance(c) : headingTolerance(c) * 1.5);
      const free = isTarget || rng.next() < 0.08; // a few decoys
      b.occupied = !free;
      berths.push(b);
      if (!free) {
        const d = sampleBoat(rng, cls.len - 0.7, cls.w - 0.85, 0.7 * cls.len);
        mooredBoats.push(slot.place(d, rng.next() < 0.25));
      }
    }
  });
  const target = berths.find((b) => b.id === tSlot.id)!;
  const fTarget = fairways[targetRow]!;
  target.approach = {
    pos: facePoint(tSlot.face, (tSlot.s0 + tSlot.s1) / 2, tSlot.berthLength + fTarget / 2),
    heading: target.heading,
  };

  // Spines, walls, breakwater.
  const channel = Math.max(1.2 * k * L, 25);
  const yBW = spineTop + channel;
  const entrance = Math.min(Math.max(2.5 * L, 30) + rng.range(0, 10), 0.6 * eastWall);
  const pontoons: Polygon[] = [...spines.map((sp) => rect(sp.xW, 0, sp.xE, spineTop)), ...rows.flatMap((r) => r.row.pontoons)];
  const startY = yBW + 8 + Math.max(3 * L, 35);
  const bounds = { min: vec(-15, -15), max: vec(eastWall + 15, startY + Math.max(2 * L, 25)) };
  const far = 400;
  const shelters: Polygon[] = [];
  for (let sx = rng.range(0, 20); sx < eastWall - 15; sx += rng.range(30, 60)) shelters.push(rect(sx, -26, sx + rng.range(10, 20), -8));

  return {
    approachDir: vec(tRow.out, 0),
    map: {
      id: '', name: '',
      bounds,
      land: [
        rect(-far, -far, eastWall + far, -3),
        rect(-far, -3, -3, yBW + 8),
        rect(eastWall + 3, -3, eastWall + far, yBW + 8),
      ],
      quays: [
        rect(-3, -3, eastWall + 3, 0),
        rect(-3, 0, 0, yBW),
        rect(eastWall, 0, eastWall + 3, yBW),
        rect(-3, yBW, eastWall - entrance, yBW + 8),
      ],
      pontoons,
      piles: [],
      bollards: rows.flatMap((r) => r.row.bollards),
      berths,
      mooredBoats,
      current: { kind: 'uniform', velocity: vec(0, 0) },
      wind: wind(c, rng.range(0, 2 * Math.PI), { shelters }),
      start: { pos: vec(eastWall - entrance / 2, startY), heading: -Math.PI / 2, speed: 0 },
      targetBerthId: target.id,
    },
  };
}
