import { describe, expect, it } from 'vitest';
import { boats } from '../../src/boats';
import { DEG, KNOT } from '../../src/core/math';
import { HOLD_SECONDS, MooringObjective, checkBerth, targetBerth } from '../../src/game/objective';
import { centroid } from '../../src/maps/geometry';
import { handmadeMaps } from '../../src/maps';
import { initialBoatState } from '../../src/physics/world';

const river = handmadeMaps.find((m) => m.id === 'river-pier-alongside')!;
const cfg = boats.yacht32!;
const berth = targetBerth(river)!;

const inBerth = (headingOffset = 0, speed = 0) => initialBoatState(centroid(berth.zone), berth.heading + headingOffset, speed);

describe('mooring objective', () => {
  it('a stopped boat lying in the berth satisfies every condition', () => {
    const c = checkBerth(inBerth(), cfg, berth);
    expect(c.inside && c.headingOk && c.stopped).toBe(true);
  });

  it('flags wrong heading, moving, and hull outside', () => {
    expect(checkBerth(inBerth(berth.headingTolerance + 5 * DEG), cfg, berth).headingOk).toBe(false);
    expect(checkBerth(inBerth(0, 0.5 * KNOT), cfg, berth).stopped).toBe(false);
    const s = inBerth();
    s.pos.x += cfg.loa;
    const c = checkBerth(s, cfg, berth);
    expect(c.inside).toBe(false);
    expect(c.insideFraction).toBeGreaterThan(0);
  });

  it('completes only after holding for the full time', () => {
    const o = new MooringObjective(berth);
    const s = inBerth();
    const dt = 1 / 120;
    let t = 0;
    for (; t < HOLD_SECONDS - 0.5; t += dt) o.update(s, cfg, t, dt);
    expect(o.done).toBe(false);
    for (; t < HOLD_SECONDS + 0.5; t += dt) o.update(s, cfg, t, dt);
    expect(o.done).toBe(true);
  });

  it('resets the hold timer when the boat moves', () => {
    const o = new MooringObjective(berth);
    const dt = 1 / 120;
    for (let i = 0; i < 120 * (HOLD_SECONDS - 1); i++) o.update(inBerth(), cfg, i * dt, dt);
    expect(o.update(inBerth(0, 0.5 * KNOT), cfg, 0, dt).held).toBe(0);
  });
});
