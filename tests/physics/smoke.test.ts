import { describe, expect, it } from 'vitest';
import { boats } from '../../src/boats';
import { calmEnvironment } from '../../src/environment';
import { createWorld, stepWorld } from '../../src/physics/world';

describe('world smoke', () => {
  it('steps every boat for 60 s under power without NaN', () => {
    for (const cfg of Object.values(boats)) {
      const w = createWorld(cfg, calmEnvironment());
      w.controls.lever = 0.6;
      w.controls.wheel = 0;
      for (let i = 0; i < 120 * 60; i++) stepWorld(w);
      const s = w.boat;
      expect([s.pos.x, s.pos.y, s.heading, s.u, s.v, s.r].every(Number.isFinite)).toBe(true);
      expect(s.u).toBeGreaterThan(0);
    }
  });

  it('is deterministic', () => {
    const run = () => {
      const w = createWorld(boats.yacht52!, calmEnvironment());
      w.controls.lever = -0.5;
      w.controls.wheel = -1;
      for (let i = 0; i < 1200; i++) stepWorld(w);
      return w.boat;
    };
    expect(run()).toEqual(run());
  });
  // Current drift is covered precisely in validation.test.ts.
});
