import { describe, expect, it } from 'vitest';
import { boats } from '../../src/boats';
import { KNOT, RHO_WATER } from '../../src/core/math';
import type { BoatConfig, ForceContribution, PhysicsModel, SimContext } from '../../src/core/types';
import { neutralControls } from '../../src/core/types';
import { calmEnvironment, createEnvironment } from '../../src/environment';
import { propellerThrust, propulsionModel, propWalkForce } from '../../src/physics/propulsion';
import { createWorld, initialBoatState, PHYSICS_DT, stepWorld } from '../../src/physics/world';

const DT = PHYSICS_DT;

/** Run only the propulsion model on a frozen hull (speed held constant). */
function runProp(cfg: BoatConfig, lever: number | ((t: number) => number), seconds: number, speed = 0, onStep?: (ctx: SimContext, m: PhysicsModel) => void) {
  const m = propulsionModel();
  const ctx: SimContext = { state: initialBoatState({ x: 0, y: 0 }, 0, speed), cfg, env: calmEnvironment(), controls: neutralControls(), t: 0 };
  const steps = Math.round(seconds / DT);
  for (let i = 0; i < steps; i++) {
    ctx.controls.lever = typeof lever === 'number' ? lever : lever(ctx.t);
    m.update!(ctx, DT);
    ctx.t += DT;
    onStep?.(ctx, m);
  }
  return { ctx, m };
}

const walk = (fs: ForceContribution[]) => fs.find((f) => f.label === 'propwalk')!;
const withHand = (cfg: BoatConfig, handedness: 'right' | 'left'): BoatConfig => ({ ...cfg, propeller: { ...cfg.propeller, handedness } });

describe('gearbox', () => {
  it('respects the gear delay from neutral', () => {
    for (const cfg of Object.values(boats)) {
      let engagedAt = -1;
      runProp(cfg, -1, 3, 0, (ctx) => {
        if (engagedAt < 0 && ctx.state.act.gear === 'astern') engagedAt = ctx.t;
        if (ctx.state.act.gear === 'neutral') expect(ctx.state.act.propThrust).toBe(0);
      });
      expect(engagedAt).toBeGreaterThanOrEqual(cfg.engine.gearDelay);
      expect(engagedAt).toBeLessThan(cfg.engine.gearDelay + 0.05);
    }
  });

  it('ahead → astern passes through neutral for at least gearDelay, and only after RPM falls', () => {
    const cfg = boats.yacht80!;
    const gears: { t: number; gear: string; rps: number }[] = [];
    runProp(cfg, (t) => (t < 10 ? 1 : -1), 16, 0, (ctx) => gears.push({ t: ctx.t, gear: ctx.state.act.gear, rps: ctx.state.act.shaftRps }));
    const leftAhead = gears.find((g) => g.t > 10 && g.gear === 'neutral')!;
    const astern = gears.find((g) => g.gear === 'astern')!;
    expect(leftAhead).toBeDefined();
    expect(astern).toBeDefined();
    // Refused at high RPM: still in ahead for a while after the lever moved.
    expect(leftAhead.t).toBeGreaterThan(10.3);
    expect(astern.t - leftAhead.t).toBeGreaterThanOrEqual(cfg.engine.gearDelay - DT);
    // In gear, RPM never below idle.
    for (const g of gears) if (g.gear !== 'neutral') expect(Math.abs(g.rps)).toBeGreaterThanOrEqual(cfg.engine.idleRps - 1e-9);
  });

  it('lever inside the detent stays neutral', () => {
    const { ctx } = runProp(boats.yacht32!, 0.04, 3);
    expect(ctx.state.act.gear).toBe('neutral');
    expect(ctx.state.act.shaftRps).toBe(0);
  });

  it('RPM follows a first-order lag', () => {
    const cfg = boats.yacht52!;
    const e = cfg.engine;
    let t0 = -1;
    let rps0 = 0;
    let rpsTau = 0;
    runProp(cfg, 1, 6, 0, (ctx) => {
      const a = ctx.state.act;
      if (t0 < 0 && a.gear === 'ahead') {
        t0 = ctx.t;
        rps0 = a.shaftRps;
      }
      if (t0 > 0 && rpsTau === 0 && ctx.t >= t0 + e.rpmTau) rpsTau = a.shaftRps;
    });
    const frac = (rpsTau - rps0) / (e.maxRps - rps0);
    expect(frac).toBeGreaterThan(0.58);
    expect(frac).toBeLessThan(0.68); // 1 − 1/e ≈ 0.632
  });
});

describe('thrust', () => {
  it('astern thrust is lower than ahead at the same lever', () => {
    for (const cfg of Object.values(boats)) {
      const ahead = runProp(cfg, 1, 10).ctx.state.act.propThrust;
      const astern = runProp(cfg, -1, 10).ctx.state.act.propThrust;
      expect(ahead).toBeGreaterThan(0);
      expect(astern).toBeLessThan(0);
      expect(-astern).toBeLessThan(0.75 * ahead);
    }
  });

  it('thrust drops with advance speed (K_T(J))', () => {
    const cfg = boats.yacht52!;
    const n = cfg.engine.maxRps;
    const t0 = propellerThrust(cfg, RHO_WATER, n, 0).thrust;
    const t6 = propellerThrust(cfg, RHO_WATER, n, 6 * KNOT).thrust;
    expect(t6).toBeLessThan(t0);
    expect(t6).toBeGreaterThan(0);
  });

  it('uses water-relative speed: a head current of the boat speed acts like rest', () => {
    const cfg = boats.yacht32!;
    const m = propulsionModel();
    const env = createEnvironment({ current: { kind: 'uniform', velocity: { x: 1.5, y: 0 } }, wind: { fromDirection: 0, speed: 0, gustiness: 0 } });
    const state = initialBoatState({ x: 0, y: 0 }, 0, 1.5); // moving with the current
    state.act.gear = 'ahead';
    state.act.shaftRps = cfg.engine.maxRps;
    const ctx: SimContext = { state, cfg, env, controls: { ...neutralControls(), lever: 1 }, t: 0 };
    m.update!(ctx, DT);
    expect(state.act.propThrust).toBeCloseTo(propellerThrust(cfg, RHO_WATER, state.act.shaftRps, 0).thrust, 6);
  });

  it('writes actuator-disc wash ahead and zero wash astern', () => {
    const cfg = boats.yacht52!;
    const ah = runProp(cfg, 1, 8).ctx.state.act;
    const D = cfg.propeller.diameter;
    expect(ah.propWashSpeed).toBeCloseTo(Math.sqrt((8 * ah.propThrust) / (RHO_WATER * Math.PI * D * D)), 6);
    expect(ah.propWashSpeed).toBeGreaterThan(3);
    expect(runProp(cfg, -1, 8).ctx.state.act.propWashSpeed).toBe(0);
  });
});

describe('calm-water top speed with the real propulsion (PLAN §8, ±5%)', () => {
  const targetKn: Record<string, number> = { yacht32: 6.5, yacht52: 8.5, yacht80: 10 };
  it.each(Object.values(boats).map((c) => [c.id, c] as const))('%s', (_id, cfg) => {
    const w = createWorld(cfg, calmEnvironment());
    w.controls.lever = 1;
    for (let i = 0; i < 120 * 240; i++) stepWorld(w);
    const kn = w.boat.u / KNOT;
    const target = targetKn[cfg.id]!;
    expect(kn).toBeGreaterThan(0.95 * target);
    expect(kn).toBeLessThan(1.05 * target);
  });

  it('bollard pull is plausible for the installed power (~0.06–0.12 kN/hp)', () => {
    const hp: Record<string, number> = { yacht32: 20, yacht52: 110, yacht80: 250 };
    for (const cfg of Object.values(boats)) {
      const kNperHp = propellerThrust(cfg, RHO_WATER, cfg.engine.maxRps, 0).thrust / 1000 / hp[cfg.id]!;
      expect(kNperHp).toBeGreaterThan(0.06);
      expect(kNperHp).toBeLessThan(0.12);
    }
  });
});

describe('prop walk', () => {
  it('RH astern at rest kicks the stern to port; LH to starboard', () => {
    for (const base of Object.values(boats)) {
      const rh = runProp(withHand(base, 'right'), -0.6, 5);
      const lh = runProp(withHand(base, 'left'), -0.6, 5);
      const fr = walk(rh.m.forces!(rh.ctx));
      const fl = walk(lh.m.forces!(lh.ctx));
      expect(fr.fy).toBeGreaterThan(0); // +y = port
      expect(fr.n).toBeLessThan(0); // stern to port → bow to starboard (clockwise)
      expect(fl.fy).toBeCloseTo(-fr.fy, 9);
      expect(fl.n).toBeCloseTo(-fr.n, 9);
    }
  });

  it('RH astern from rest swings the boat clockwise in the full world', () => {
    const w = createWorld(withHand(boats.yacht52!, 'right'), calmEnvironment());
    w.controls.lever = -0.5;
    for (let i = 0; i < 120 * 4; i++) stepWorld(w);
    expect(w.boat.r).toBeLessThan(0);
    const wl = createWorld(withHand(boats.yacht52!, 'left'), calmEnvironment());
    wl.controls.lever = -0.5;
    for (let i = 0; i < 120 * 4; i++) stepWorld(wl);
    expect(wl.boat.r).toBeGreaterThan(0);
  });

  it('is much stronger astern than ahead', () => {
    const cfg = boats.yacht52!;
    const ahead = Math.abs(propWalkForce(cfg, 'ahead', 1000, 0));
    const astern = Math.abs(propWalkForce(cfg, 'astern', -1000, 0));
    expect(astern).toBeGreaterThan(2.5 * ahead);
    expect(Math.sign(propWalkForce(cfg, 'ahead', 1000, 0))).toBe(-Math.sign(propWalkForce(cfg, 'astern', -1000, 0)));
  });

  it('fades above ~2 kn of sternway', () => {
    for (const cfg of Object.values(boats)) {
      const atRest = Math.abs(propWalkForce(cfg, 'astern', -1000, 0));
      const at2kn = Math.abs(propWalkForce(cfg, 'astern', -1000, -2 * KNOT));
      const at3kn = Math.abs(propWalkForce(cfg, 'astern', -1000, -3 * KNOT));
      expect(at2kn).toBeLessThan(0.4 * atRest);
      expect(at3kn).toBeLessThan(0.3 * atRest);
    }
  });

  it('saildrive walks less than a shaft drive', () => {
    const sd = boats.yacht32!.propeller;
    expect(sd.drive).toBe('saildrive');
    for (const cfg of [boats.yacht52!, boats.yacht80!]) {
      expect(cfg.propeller.drive).toBe('shaft');
      expect(sd.walkAstern).toBeLessThan(cfg.propeller.walkAstern);
    }
  });

  it('no walk in neutral', () => {
    const { ctx, m } = runProp(boats.yacht52!, 0, 2);
    expect(walk(m.forces!(ctx)).fy).toBe(0);
  });
});
