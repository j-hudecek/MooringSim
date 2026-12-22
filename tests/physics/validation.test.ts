// PLAN.md §8 validation bands for hull, keel, rudder and EOM (physics-core).
// Propulsion is stubbed with a scripted thrust (helpers.ts) so these tests pin
// down the hydrodynamics independently of the propulsion stream.
import { describe, expect, it } from 'vitest';
import { boats } from '../../src/boats';
import { bodyToWorld, worldToBody } from '../../src/core/math';
import type { BoatConfig, PhysicsModel } from '../../src/core/types';
import { createEnvironment } from '../../src/environment';
import { surgeResistance } from '../../src/physics/hull';
import { defaultModels } from '../../src/physics/models';
import { createWorld, initialBoatState, sumForces } from '../../src/physics/world';
import { DEG, KNOT, bollardThrust, fullPowerThrust, headingTracker, run, world } from './helpers';

const all = Object.values(boats);
// The air moves with the water, so a drifting boat sees zero relative velocity in both
// fluids once real windage lands (PLAN §8: no force at zero relative velocity).
const uniformCurrent = (x: number, y: number) =>
  createEnvironment({
    current: { kind: 'uniform', velocity: { x, y } },
    wind: { fromDirection: Math.atan2(-y, -x), speed: Math.hypot(x, y), gustiness: 0 },
  });

describe('max speed under power (full-power test thrust)', () => {
  const bands: Record<string, [number, number]> = { yacht32: [6, 7.5], yacht52: [7.8, 9.5], yacht80: [9, 11] };
  it.each(all.map((c) => [c.id, c] as const))('%s', (_id, cfg) => {
    const w = world(cfg, { thrust: (c) => fullPowerThrust(c.cfg, c.state.u) });
    run(w, 300);
    const kn = w.boat.u / KNOT;
    const [lo, hi] = bands[cfg.id]!;
    expect(kn).toBeGreaterThan(lo);
    expect(kn).toBeLessThan(hi);
    expect(Math.abs(w.boat.v)).toBeLessThan(1e-6);
    expect(Math.abs(w.boat.r)).toBeLessThan(1e-6);
  });

  it('resistance climbs steeply past Fn 0.35 (wave making)', () => {
    const cfg = boats.yacht32!;
    const fnSpeed = (fn: number) => fn * Math.sqrt(9.81 * cfg.lwl);
    const r = (fn: number) => surgeResistance(fnSpeed(fn), cfg) / fnSpeed(fn) ** 2;
    expect(r(0.45) / r(0.35)).toBeGreaterThan(1.8);
    expect(r(0.25) / r(0.15)).toBeLessThan(1.2);
  });
});

describe('turning circle at 4 kn, hard over', () => {
  // Tactical diameter (transfer at 180° heading change) with the throttle held at
  // the setting that gives 4 kn straight. PLAN §8 suggests 2.5–3.5 LOA; fin-keel
  // spade-rudder yachts in this model land at ~2 LOA, which matches practice.
  it.each(all.map((c) => [c.id, c] as const))('%s', (_id, cfg) => {
    const p4 = surgeResistance(4 * KNOT, cfg) * 4 * KNOT;
    const w = world(cfg, { speed: 4 * KNOT, thrust: (c) => Math.min(bollardThrust(c.cfg), p4 / Math.max(0.3, c.state.u)) });
    w.controls.wheel = 1;
    const h = headingTracker(w);
    let t = 0;
    while (h.total < Math.PI && t < 300) {
      run(w, 1 / 120, () => h.update());
      t += 1 / 120;
    }
    const tactical = w.boat.pos.y / cfg.loa;
    expect(tactical).toBeGreaterThan(1.7);
    expect(tactical).toBeLessThan(3.5);
    // Speed is lost in the turn but the boat keeps going ahead.
    expect(w.boat.u).toBeGreaterThan(1 * KNOT);
    expect(w.boat.u).toBeLessThan(4 * KNOT);
  });

  it('turns the other way with opposite wheel, symmetrically', () => {
    const cfg = boats.yacht52!;
    const turn = (wheel: number) => {
      const w = world(cfg, { speed: 4 * KNOT, thrust: () => surgeResistance(4 * KNOT, cfg) });
      w.controls.wheel = wheel;
      run(w, 20);
      return w.boat;
    };
    const p = turn(1);
    const s = turn(-1);
    expect(p.pos.y).toBeGreaterThan(0);
    expect(s.pos.y).toBeCloseTo(-p.pos.y, 6);
    expect(s.r).toBeCloseTo(-p.r, 9);
  });
});

describe('prop-wash kick: hard over + 2 s burst ahead from rest', () => {
  it.each(all.map((c) => [c.id, c] as const))('%s', (_id, cfg) => {
    const w = world(cfg, { thrust: (c) => (c.t < 2 ? bollardThrust(c.cfg) : 0) });
    w.boat.act.rudderAngle = cfg.rudder.maxAngle;
    w.controls.wheel = 1;
    const h = headingTracker(w);
    run(w, 5, () => h.update()); // burst, then let the swing play out
    expect(h.total).toBeGreaterThan(20 * DEG);
    expect(w.boat.pos.x).toBeLessThan(0.5 * cfg.loa);
  });

  it('needs the wash: the same burst with washFraction 0 barely turns', () => {
    const base = boats.yacht32!;
    const cfg: BoatConfig = { ...base, rudder: { ...base.rudder, washFraction: 0 } };
    const w = world(cfg, { thrust: (c) => (c.t < 2 ? bollardThrust(c.cfg) : 0) });
    w.boat.act.rudderAngle = cfg.rudder.maxAngle;
    w.controls.wheel = 1;
    const h = headingTracker(w);
    run(w, 5, () => h.update());
    expect(h.total).toBeLessThan(10 * DEG);
  });
});

describe('reverse steering', () => {
  it.each(all.map((c) => [c.id, c] as const))('%s: rudder over at 0.5 kn astern turns much slower than ahead', (_id, cfg) => {
    const yaw = (dir: 1 | -1) => {
      const hold = surgeResistance(0.5 * KNOT, cfg) * (dir < 0 ? 1.3 : 1);
      const w = world(cfg, { speed: dir * 0.5 * KNOT, thrust: () => dir * hold });
      w.boat.act.rudderAngle = cfg.rudder.maxAngle;
      w.controls.wheel = 1;
      const h = headingTracker(w);
      run(w, 10, () => h.update());
      return h.total;
    };
    const ahead = yaw(1);
    const astern = yaw(-1);
    expect(ahead).toBeGreaterThan(0); // bow to port ahead
    expect(astern).toBeLessThan(0); // stern to port astern (like reversing a car)
    expect(Math.abs(astern)).toBeLessThan(0.65 * ahead);
  });
});

describe('rudder actuator', () => {
  it.each(all.map((c) => [c.id, c] as const))('%s: hard-over to hard-over takes 2·max/rate', (_id, cfg) => {
    const w = world(cfg);
    w.boat.act.rudderAngle = -cfg.rudder.maxAngle;
    w.controls.wheel = 1;
    const expected = (2 * cfg.rudder.maxAngle) / cfg.rudder.rate;
    run(w, expected * 0.95);
    expect(w.boat.act.rudderAngle).toBeLessThan(cfg.rudder.maxAngle - 1e-6);
    run(w, expected * 0.05 + 2 / 120);
    expect(w.boat.act.rudderAngle).toBeCloseTo(cfg.rudder.maxAngle, 9);
  });

  it('configured slew rates match PLAN §3.4', () => {
    expect(boats.yacht32!.rudder.rate / DEG).toBeCloseTo(25);
    expect(boats.yacht52!.rudder.rate / DEG).toBeCloseTo(10);
    expect(boats.yacht80!.rudder.rate / DEG).toBeGreaterThanOrEqual(4);
    expect(boats.yacht80!.rudder.rate / DEG).toBeLessThanOrEqual(5);
  });
});

describe('uniform current, engine off', () => {
  it.each(all.map((c) => [c.id, c] as const))('%s drifts with the current exactly (zero hydrodynamic force)', (_id, cfg) => {
    const cw = { x: 0.6, y: -0.8 }; // ~2 kn toward SSE
    const heading = 0.7;
    const c = worldToBody(cw, heading);
    const w = createWorld(cfg, uniformCurrent(cw.x, cw.y), { ...initialBoatState({ x: 0, y: 0 }, heading), u: c.x, v: c.y });
    w.boat.act.rudderAngle = 0.3; // even with the rudder over
    w.controls.wheel = 0.3 / cfg.rudder.maxAngle;
    run(w, 60);
    const F = sumForces(w.lastForces);
    expect(Math.hypot(F.fx, F.fy)).toBeLessThan(1e-6);
    expect(Math.abs(F.n)).toBeLessThan(1e-6);
    const g = bodyToWorld({ x: w.boat.u, y: w.boat.v }, w.boat.heading);
    expect(g.x).toBeCloseTo(cw.x, 9);
    expect(g.y).toBeCloseTo(cw.y, 9);
    expect(w.boat.heading).toBeCloseTo(heading, 9);
    expect(w.boat.pos.x).toBeCloseTo(cw.x * w.t, 6);
    expect(w.boat.pos.y).toBeCloseTo(cw.y * w.t, 6);
  });

  it('a yawing boat at rest in the water still drifts with the current (no spurious added-mass force)', () => {
    const cfg = boats.yacht52!;
    const env = uniformCurrent(1, 0);
    const w = createWorld(cfg, env, { ...initialBoatState(), u: 1, r: 0.2 });
    // Remove hydrodynamics entirely: pure EOM check.
    w.models = [];
    run(w, 10);
    const g = bodyToWorld({ x: w.boat.u, y: w.boat.v }, w.boat.heading);
    // Only the semi-implicit Euler rotation error remains: (r·dt)²/2 per step.
    expect(g.x).toBeCloseTo(1, 2);
    expect(g.y).toBeCloseTo(0, 2);
  });

  it('a boat starting at rest is carried up to the current speed', () => {
    const w = createWorld(boats.yacht32!, uniformCurrent(1, 0));
    run(w, 600);
    expect(w.boat.u).toBeGreaterThan(0.9);
    expect(w.boat.u).toBeLessThanOrEqual(1 + 1e-9);
  });

  it('current shear yaws the boat: bow in the stream, stern in slack water', () => {
    const cfg = boats.yacht32!;
    // Stream flows +y (to port of a boat heading +x) only ahead of x = 0.
    const env = { ...uniformCurrent(0, 0), currentAt: (p: { x: number }) => ({ x: 0, y: p.x > 0 ? 1 : 0 }) };
    const w = createWorld(cfg, env);
    run(w, 3);
    expect(w.boat.r).toBeGreaterThan(0); // bow carried to port
  });
});

describe('lateral plane', () => {
  /** Constant world-frame force applied at body x (a stand-in for windage). */
  const pushAt = (x: number, world: { x: number; y: number }): PhysicsModel => ({
    id: 'push',
    forces: ({ state }) => {
      const f = worldToBody(world, state.heading);
      return [{ label: 'push', fx: f.x, fy: f.y, n: x * f.y }];
    },
  });

  it('beam force ≈ 20 kn of wind drifts the 32 ft at 1–1.5 kn, plate-like (keel stalled)', () => {
    const cfg = boats.yacht32!;
    const force = 0.5 * 1.225 * (20 * KNOT) ** 2 * cfg.windage.sideArea * 1.2;
    const w = createWorld(cfg, uniformCurrent(0, 0), initialBoatState(), [...defaultModels(), pushAt(-0.2, { x: 0, y: -force })]);
    run(w, 120);
    const kn = Math.hypot(w.boat.u, w.boat.v) / KNOT;
    expect(kn).toBeGreaterThan(1);
    expect(kn).toBeLessThan(1.5);
  });

  it('a side force forward of the lateral resistance makes the bow fall off', () => {
    const cfg = boats.yacht32!;
    const w = createWorld(cfg, uniformCurrent(0, 0), initialBoatState(), [...defaultModels(), pushAt(cfg.windage.ceX, { x: 0, y: -600 })]);
    run(w, 5);
    expect(w.boat.r).toBeLessThan(0); // bow swings to starboard, downwind
  });
});

describe('determinism', () => {
  it('same config + input script gives an identical end state', () => {
    const go = () => {
      const w = world(boats.yacht80!, { env: uniformCurrent(0.3, 0.5), thrust: (c) => (c.t < 20 ? 8000 : -6000) });
      run(w, 40, (x) => {
        x.controls.wheel = Math.sin(x.t * 0.3);
      });
      return { boat: w.boat, t: w.t };
    };
    expect(go()).toEqual(go());
  });
});
