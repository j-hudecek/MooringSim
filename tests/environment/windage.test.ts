import { describe, expect, it } from 'vitest';
import { boats, yacht32 } from '../../src/boats';
import { DEG, KNOT, RHO_WATER, wrapAngle } from '../../src/core/math';
import { neutralControls, type BoatConfig, type Environment, type SimContext } from '../../src/core/types';
import { createEnvironment } from '../../src/environment';
import { windageCeX, windageForce, windageModel } from '../../src/physics/windage';
import { createWorld, initialBoatState, stepWorld } from '../../src/physics/world';

const W20 = 20 * KNOT;
/** Hull lateral area and centre of lateral resistance from the strip draft profile. */
const lateral = (cfg: BoatConfig) => {
  const area = cfg.strips.reduce((s, x) => s + x.draft * x.dx, 0);
  const clr = cfg.strips.reduce((s, x) => s + x.x * x.draft * x.dx, 0) / area;
  return { area, clr };
};

describe('windage force', () => {
  it('beam wind from port pushes to starboard and turns the bow downwind', () => {
    // Air moving toward −y (starboard) = wind from port.
    const f = windageForce(yacht32.windage, yacht32.loa, { x: 0, y: -W20 });
    expect(f.fy).toBeLessThan(0);
    expect(f.n).toBeLessThan(0); // clockwise: bow to starboard, away from the wind
    expect(Math.abs(f.fx)).toBeLessThan(1e-6 * Math.abs(f.fy));
  });

  it('is mirror-symmetric for wind from starboard', () => {
    const p = windageForce(yacht32.windage, yacht32.loa, { x: 3, y: -W20 });
    const s = windageForce(yacht32.windage, yacht32.loa, { x: 3, y: W20 });
    expect(s.fx).toBeCloseTo(p.fx, 9);
    expect(s.fy).toBeCloseTo(-p.fy, 9);
    expect(s.n).toBeCloseTo(-p.n, 9);
  });

  it('head wind pushes aft with no side force; stern wind pushes ahead', () => {
    const h = windageForce(yacht32.windage, yacht32.loa, { x: -W20, y: 0 });
    expect(h.fx).toBeLessThan(0);
    expect(Math.abs(h.fy)).toBeLessThan(1e-9);
    expect(Math.abs(h.n)).toBeLessThan(1e-9);
    expect(windageForce(yacht32.windage, yacht32.loa, { x: W20, y: 0 }).fx).toBeGreaterThan(0);
  });

  it('scales with the square of apparent wind speed', () => {
    const a = windageForce(yacht32.windage, yacht32.loa, { x: 0, y: -10 });
    const b = windageForce(yacht32.windage, yacht32.loa, { x: 0, y: -20 });
    expect(b.fy / a.fy).toBeCloseTo(4, 9);
  });

  it('damps yaw rotation in still air', () => {
    expect(windageForce(yacht32.windage, yacht32.loa, { x: 0, y: 0 }, 0.2).n).toBeLessThan(0);
    expect(windageForce(yacht32.windage, yacht32.loa, { x: 0, y: 0 }, -0.2).n).toBeGreaterThan(0);
  });

  it('uses apparent wind: a boat drifting with the wind feels nothing', () => {
    const env: Environment = { ...createEnvironment({ current: { kind: 'uniform', velocity: { x: 0, y: 0 } }, wind: { fromDirection: 90 * DEG, speed: 5, gustiness: 0 } }) };
    const state = initialBoatState({ x: 0, y: 0 }, 0);
    state.v = -5; // heading east, moving south at wind speed
    const ctx: SimContext = { state, cfg: yacht32, env, controls: neutralControls(), t: 0 };
    const [f] = windageModel().forces!(ctx);
    expect(Math.hypot(f!.fx, f!.fy, f!.n)).toBeLessThan(1e-6);
  });
});

describe('windage tuning (PLAN.md §3.7, §8 beam-wind drift)', () => {
  it('32 ft drifts ~1–1.5 kn sideways in 20 kn beam wind (strip cross-flow, C_D = 1.0)', () => {
    const { area } = lateral(yacht32);
    const fy = -windageForce(yacht32.windage, yacht32.loa, { x: 0, y: -W20 }).fy;
    const drift = Math.sqrt(fy / (0.5 * RHO_WATER * 1.0 * area)) / KNOT;
    expect(drift).toBeGreaterThan(1.0);
    expect(drift).toBeLessThan(1.5);
  });

  for (const cfg of Object.values(boats)) {
    it(`${cfg.id}: CE forward of the lateral resistance in beam wind, balancing beam-to-quarter`, () => {
      const { clr } = lateral(cfg);
      expect(windageCeX(cfg.windage, cfg.loa, 90 * DEG)).toBeGreaterThan(clr);
      let balance = NaN;
      for (let g = 90; g <= 180; g++) if (windageCeX(cfg.windage, cfg.loa, g * DEG) <= clr) { balance = g; break; }
      expect(balance).toBeGreaterThanOrEqual(110);
      expect(balance).toBeLessThanOrEqual(150);
    });
  }

  it('full trajectory (loose): stopped 32 ft in 20 kn beam wind drifts downwind and its bow falls off', () => {
    // Hull forces belong to physics-core and are still placeholders: keep the bands wide.
    const env = createEnvironment({ current: { kind: 'uniform', velocity: { x: 0, y: 0 } }, wind: { fromDirection: 90 * DEG, speed: W20, gustiness: 0 } });
    const w = createWorld(yacht32, env, initialBoatState({ x: 0, y: 0 }, 0)); // heading east, wind from the north (port beam)
    for (let i = 0; i < 120 * 20; i++) stepWorld(w);
    expect(wrapAngle(w.boat.heading)).toBeLessThan(0); // bow turned toward starboard (south, downwind)
    for (let i = 0; i < 120 * 280; i++) stepWorld(w);
    expect(w.boat.pos.y).toBeLessThan(-10);
    // Settles with the wind beam-to-quarter (wind from the north = 90° world; angle off the bow = 90° − heading).
    const offBow = 90 - wrapAngle(w.boat.heading) / DEG;
    expect(offBow).toBeGreaterThan(100);
    expect(offBow).toBeLessThan(160);
    // Once settled the keel turns drift into a slow run under bare poles: little sideways slip, modest speed.
    expect(Math.abs(w.boat.v) / KNOT).toBeLessThan(1.5);
    expect(Math.hypot(w.boat.u, w.boat.v) / KNOT).toBeLessThan(5);
  });
});
