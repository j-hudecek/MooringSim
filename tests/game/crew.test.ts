import { describe, expect, it } from 'vitest';
import { boats } from '../../src/boats';
import { KNOT, vec } from '../../src/core/math';
import type { MapData } from '../../src/core/types';
import { createEnvironment } from '../../src/environment';
import { Crew, HOOK_TIME, LASSO_TIME, LinesObjective, SECURED_HOLD, shoreGeometry } from '../../src/game/crew';
import { rect } from '../../src/maps/geometry';
import { addLine, boatPointWorld, lineSpan } from '../../src/physics/lines';
import { PHYSICS_DT, createWorld, initialBoatState, stepWorld } from '../../src/physics/world';

const cfg = boats.yacht32!;

/** Pontoon along y = 0..2, berth alongside to its south, optional current and a buoy. */
function testMap(current = vec(), buoy = false): MapData {
  return {
    id: 'test', name: 'test',
    bounds: { min: vec(-100, -100), max: vec(100, 100) },
    land: [], quays: [], pontoons: [rect(-20, 0, 20, 2)], piles: [], bollards: [],
    berths: buoy
      ? [{ id: 'B1', zone: rect(-30, -60, -15, -50), heading: 0, headingTolerance: 1, occupied: false, kind: 'buoy' }]
      : [{ id: 'P1', zone: rect(-7, -4, 7, 0), heading: 0, headingTolerance: 0.2, occupied: false, side: 'port', kind: 'alongside' }],
    mooredBoats: [],
    buoys: buoy ? [{ pos: vec(-12, -55), radius: 0.4 }] : [],
    current: { kind: 'uniform', velocity: current },
    wind: { fromDirection: 0, speed: 0, gustiness: 0 },
    start: { pos: vec(0, -2), heading: 0, speed: 0 },
    targetBerthId: buoy ? 'B1' : 'P1',
  };
}

function setup(map: MapData, pos = vec(0, -2), heading = 0) {
  const world = createWorld(cfg, createEnvironment(map), initialBoatState(pos, heading, 0));
  const geo = shoreGeometry(map);
  const crew = new Crew(cfg, geo, world.lines);
  const run = (seconds: number) => {
    for (let i = 0; i < seconds / PHYSICS_DT; i++) {
      crew.update(world.boat, PHYSICS_DT);
      stepWorld(world);
    }
  };
  return { world, geo, crew, run };
}

const nearestCleat = (geo: ReturnType<typeof shoreGeometry>, p: { x: number; y: number }) => {
  let best = 0;
  geo.cleats.forEach((c, i) => {
    if (Math.hypot(c.pos.x - p.x, c.pos.y - p.y) < Math.hypot(geo.cleats[best]!.pos.x - p.x, geo.cleats[best]!.pos.y - p.y)) best = i;
  });
  return best;
};

describe('mooring lines', () => {
  it('a bow line holds the boat against a 1 kn current', () => {
    const { world, run } = setup(testMap(vec(-1 * KNOT, 0)), vec(0, -2), 0);
    const bow = cfg.cleats.find((c) => c.id === 'bowP')!;
    const p = boatPointWorld(world.boat, bow.pos);
    const line = addLine(world.lines, { cleatId: 'bowP', boatPoint: bow.pos, anchor: { x: p.x + 4, y: p.y + 0.5 }, anchorLabel: 'cleat', length: 4 });
    run(90);
    expect(world.lines.lines).toHaveLength(1);
    expect(Math.hypot(world.boat.u, world.boat.v)).toBeLessThan(0.05);
    expect(lineSpan(world.boat, line)).toBeLessThan(4.3);
    expect(line.tension).toBeGreaterThan(5); // hull drag at 1 kn is only ~15 N
  });

  it('snubbing a short line at 4 kn parts it', () => {
    const { world, run } = setup(testMap(), vec(0, -2), 0);
    world.boat.u = 4 * KNOT;
    const st = cfg.cleats.find((c) => c.id === 'sternP')!;
    const p = boatPointWorld(world.boat, st.pos);
    addLine(world.lines, { cleatId: 'sternP', boatPoint: st.pos, anchor: { ...p }, anchorLabel: 'cleat', length: 1 });
    run(3);
    expect(world.lines.lines).toHaveLength(0);
    expect(world.lines.events[0]?.kind).toBe('parted');
  });
});

describe('crew', () => {
  it('steps ashore alongside and makes the midships line fast', () => {
    const { world, geo, crew, run } = setup(testMap());
    expect(crew.goToStation(world.boat, 0, 'midP').ok).toBe(true);
    run(8);
    expect(crew.members[0]!.station).toBe('midP');
    const target = nearestCleat(geo, boatPointWorld(world.boat, cfg.cleats.find((c) => c.id === 'midP')!.pos));
    const r = crew.useShoreCleat(world.boat, 0, target);
    expect(r.ok).toBe(true);
    run(8);
    expect(crew.members[0]!.aboard).toBe(false);
    expect(world.lines.lines.map((l) => l.cleatId)).toEqual(['midP']);
  });

  it('steps ashore from the bow: the gap is measured at the rail, not the centreline cleat', () => {
    const { world, geo, crew, run } = setup(testMap());
    const m = crew.members[0]!;
    m.station = 'bowP';
    m.pos = { ...cfg.cleats.find((c) => c.id === 'bowP')!.pos };
    const bow = boatPointWorld(world.boat, m.pos);
    expect(crew.useShoreCleat(world.boat, 0, nearestCleat(geo, vec(bow.x + 2, 0))).ok).toBe(true);
    run(8);
    expect(world.lines.lines.map((l) => l.cleatId)).toEqual(['bowP']);
  });

  it('refuses to step ashore across a wide gap, and throws to crew already ashore', () => {
    const { world, geo, crew, run } = setup(testMap(), vec(0, -6));
    crew.goToStation(world.boat, 0, 'midP');
    run(8);
    const target = nearestCleat(geo, vec(0, 0));
    const r = crew.useShoreCleat(world.boat, 0, target);
    expect(r.ok).toBe(false);
    expect(r.text).toMatch(/gap/);
    // Put crew 2 ashore by hand, within throwing range.
    const c = crew.members[1]!;
    c.aboard = false; c.station = null; c.pos = vec(0, 0.5);
    expect(crew.useShoreCleat(world.boat, 0, target).ok).toBe(true);
    run(8);
    expect(world.lines.lines).toHaveLength(1);
  });

  it('picks up a buoy from the bow when slow and close', () => {
    // Bow (x = 4.6) about 1.5 m short of the buoy at (-12, -55).
    const { world, geo, crew, run } = setup(testMap(vec(), true), vec(-12 - 4.6 - 1.5, -55), 0);
    crew.goToStation(world.boat, 0, 'bowP');
    run(15);
    expect(crew.hookBuoy(world.boat, 0, 0).ok).toBe(true);
    run(HOOK_TIME + 0.2);
    expect(world.lines.lines[0]?.anchorLabel).toBe('buoy');
    expect(geo.buoys).toHaveLength(1);
  });

  /** Box berth: bows-in to the pontoon (bow ~0.6 m off it), piles either side of the stern. */
  function boxMap(): MapData {
    return { ...testMap(), piles: [{ pos: vec(-2.2, -9), radius: 0.3 }, { pos: vec(2.2, -9), radius: 0.3 }], berths: [], targetBerthId: undefined };
  }
  const boxPos = vec(0, -0.6 - cfg.loa / 2);

  it('carries the stern line forward along the deck and takes it ashore from the bow (aft spring)', () => {
    const { world, geo, crew, run } = setup(boxMap(), boxPos, Math.PI / 2);
    const m = crew.members[0]!;
    m.station = 'sternP';
    m.pos = { ...cfg.cleats.find((c) => c.id === 'sternP')!.pos };
    const target = nearestCleat(geo, vec(-1, 0));
    // From the stern the pontoon is far out of reach.
    expect(crew.useShoreCleat(world.boat, 0, target).ok).toBe(false);
    expect(crew.goToStation(world.boat, 0, 'sternP').ok).toBe(true); // pick up the line
    expect(m.lead).toBe('sternP');
    expect(crew.lineInUse('sternP')).toBe(true);
    crew.goToStation(world.boat, 0, 'bowP');
    run(15);
    expect(m.station).toBe('bowP');
    expect(m.lead).toBe('sternP');
    expect(crew.useShoreCleat(world.boat, 0, target).ok).toBe(true);
    run(10);
    expect(m.aboard).toBe(false);
    expect(world.lines.lines.map((l) => [l.cleatId, l.anchorLabel])).toEqual([['sternP', 'cleat']]);
    expect(world.lines.lines[0]!.boatPoint.x).toBeLessThan(0); // counts as the aft line
  });

  it('puts a carried line down by clicking their own cleat again', () => {
    const { world, crew } = setup(boxMap(), boxPos, Math.PI / 2);
    const m = crew.members[0]!;
    m.station = 'sternP';
    crew.goToStation(world.boat, 0, 'sternP');
    expect(crew.goToStation(world.boat, 0, 'sternP').ok).toBe(true);
    expect(m.lead).toBe(null);
    expect(crew.lineInUse('sternP')).toBe(false);
  });

  it('lassoes a pile from the stern when slow and close', () => {
    const { world, crew, run } = setup(boxMap(), boxPos, Math.PI / 2);
    const m = crew.members[0]!;
    m.station = 'sternP'; // port side faces west, towards the pile at x = -2.2
    m.pos = { ...cfg.cleats.find((c) => c.id === 'sternP')!.pos };
    expect(crew.lassoPile(world.boat, 0, 1).ok).toBe(false); // the east pile is beyond 3 m from the port quarter
    expect(crew.lassoPile(world.boat, 0, 0).ok).toBe(true);
    run(LASSO_TIME + 0.2);
    expect(world.lines.lines.map((l) => [l.cleatId, l.anchorLabel])).toEqual([['sternP', 'pile']]);
  });

  it('refuses to lasso a pile at speed', () => {
    const { world, crew } = setup(boxMap(), boxPos, Math.PI / 2);
    world.boat.u = 2.5 * KNOT;
    const m = crew.members[0]!;
    m.station = 'sternP';
    m.pos = { ...cfg.cleats.find((c) => c.id === 'sternP')!.pos };
    const r = crew.lassoPile(world.boat, 0, 0);
    expect(r.ok).toBe(false);
    expect(r.text).toMatch(/fast/);
  });

  /** Bow and stern lines from the port cleats to the pontoon, `slack` m longer than the span. */
  function tieUp(world: ReturnType<typeof setup>['world'], slack: number) {
    for (const id of ['bowP', 'sternP']) {
      const c = cfg.cleats.find((x) => x.id === id)!;
      const p = boatPointWorld(world.boat, c.pos);
      const anchor = { x: p.x + (id === 'bowP' ? 3 : -3), y: 0.3 };
      addLine(world.lines, { cleatId: id, boatPoint: c.pos, anchor, anchorLabel: 'cleat', length: Math.hypot(anchor.x - p.x, anchor.y - p.y) + slack });
    }
  }

  function settle(map: MapData, world: ReturnType<typeof setup>['world'], crew: Crew, run: (s: number) => void) {
    const obj = new LinesObjective(map, crew.geo);
    let st = obj.update(world.boat, cfg, world.lines, 0, PHYSICS_DT);
    for (let t = 0; t < SECURED_HOLD + 2 && !obj.done; t += PHYSICS_DT) {
      run(PHYSICS_DT);
      st = obj.update(world.boat, cfg, world.lines, t, PHYSICS_DT);
    }
    return { obj, st };
  }

  it('secured with snug fore and aft lines, inside the berth and straight', () => {
    const map = testMap();
    const { world, crew, run } = setup(map);
    const before = new LinesObjective(map, crew.geo).update(world.boat, cfg, world.lines, 0, PHYSICS_DT);
    expect(before.items.find((i) => i.text.startsWith('stern line'))!.ok).toBe(false);
    tieUp(world, 0.1);
    expect(settle(map, world, crew, run).obj.done).toBe(true);
  });

  it('slack lines do not count: the checklist asks to take them in', () => {
    const map = testMap();
    const { world, crew, run } = setup(map);
    tieUp(world, 1.5);
    const { obj, st } = settle(map, world, crew, run);
    expect(obj.done).toBe(false);
    expect(st.items.some((i) => i.text.startsWith('take in the slack'))).toBe(true);
  });

  it('a crooked boat in the berth is not secured', () => {
    const map = testMap();
    const { world, crew, run } = setup(map, vec(0, -2), 0.3);
    tieUp(world, 0.1);
    const { obj, st } = settle(map, world, crew, run);
    expect(obj.done).toBe(false);
    expect(st.items.some((i) => i.text.startsWith('straighten up'))).toBe(true);
  });

  it('without a target berth, any pontoon counts when alongside', () => {
    const map = { ...testMap(), targetBerthId: undefined };
    const { world, crew, run } = setup(map);
    tieUp(world, 0.1);
    const { obj, st } = settle(map, world, crew, run);
    expect(st.items.find((i) => i.text === 'alongside')?.ok).toBe(true);
    expect(obj.done).toBe(true);
  });
});
