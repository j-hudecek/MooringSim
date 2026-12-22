import { describe, expect, it } from 'vitest';
import { boats } from '../../src/boats';
import { KNOT } from '../../src/core/math';
import type { BoatConfig, PhysicsModel, SimContext } from '../../src/core/types';
import { neutralControls } from '../../src/core/types';
import { calmEnvironment } from '../../src/environment';
import { coolTime, RESTART_HEAT, thrustersModel } from '../../src/physics/thrusters';
import { createWorld, initialBoatState, PHYSICS_DT, stepWorld } from '../../src/physics/world';

const DT = PHYSICS_DT;

function makeCtx(cfg: BoatConfig, speed = 0): { ctx: SimContext; m: PhysicsModel } {
  return { m: thrustersModel(), ctx: { state: initialBoatState({ x: 0, y: 0 }, 0, speed), cfg, env: calmEnvironment(), controls: neutralControls(), t: 0 } };
}

function run(ctx: SimContext, m: PhysicsModel, seconds: number, onStep?: () => void) {
  const steps = Math.round(seconds / DT);
  for (let i = 0; i < steps; i++) {
    m.update!(ctx, DT);
    ctx.t += DT;
    onStep?.();
  }
}

const bowYaw = (ctx: SimContext, m: PhysicsModel) => m.forces!(ctx).find((f) => f.label === 'bowThruster')!.n;

describe('thrusters', () => {
  it('spools up over ~spoolTau', () => {
    const cfg = boats.yacht80!;
    const { ctx, m } = makeCtx(cfg);
    ctx.controls.bowThruster = 1;
    run(ctx, m, cfg.bowThruster!.spoolTau);
    expect(ctx.state.act.bowThrust).toBeGreaterThan(0.55);
    expect(ctx.state.act.bowThrust).toBeLessThan(0.7);
    run(ctx, m, 3);
    expect(ctx.state.act.bowThrust).toBeGreaterThan(0.99);
  });

  it('on/off (52 ft) gives full thrust from a partial stick; proportional (80 ft) does not', () => {
    const a = makeCtx(boats.yacht52!);
    a.ctx.controls.bowThruster = 0.4;
    run(a.ctx, a.m, 3);
    expect(a.ctx.state.act.bowThrust).toBeGreaterThan(0.99);
    const b = makeCtx(boats.yacht80!);
    b.ctx.controls.bowThruster = 0.4;
    run(b.ctx, b.m, 3);
    expect(b.ctx.state.act.bowThrust).toBeCloseTo(0.4, 2);
  });

  it('boats without thrusters produce nothing', () => {
    const { ctx, m } = makeCtx(boats.yacht32!);
    ctx.controls.bowThruster = 1;
    run(ctx, m, 2);
    expect(m.forces!(ctx)).toEqual([]);
    expect(ctx.state.act.thrusterHeat).toBe(0);
  });

  it('+1 bow thrust pushes the bow to port (CCW yaw)', () => {
    const { ctx, m } = makeCtx(boats.yacht52!);
    ctx.controls.bowThruster = 1;
    run(ctx, m, 2);
    const f = m.forces!(ctx)[0]!;
    expect(f.fy).toBeGreaterThan(0);
    expect(f.n).toBeGreaterThan(0);
  });

  it('yaw moment at 4 kn is under 20% of that at rest', () => {
    for (const cfg of [boats.yacht52!, boats.yacht80!]) {
      const rest = makeCtx(cfg, 0);
      const fast = makeCtx(cfg, 4 * KNOT);
      rest.ctx.controls.bowThruster = fast.ctx.controls.bowThruster = 1;
      run(rest.ctx, rest.m, 2);
      run(fast.ctx, fast.m, 2);
      expect(Math.abs(bowYaw(fast.ctx, fast.m))).toBeLessThan(0.2 * Math.abs(bowYaw(rest.ctx, rest.m)));
      // Halfway to fadeSpeed: about half effect.
      const mid = makeCtx(cfg, cfg.bowThruster!.fadeSpeed / 2);
      mid.ctx.controls.bowThruster = 1;
      run(mid.ctx, mid.m, 2);
      expect(bowYaw(mid.ctx, mid.m) / bowYaw(rest.ctx, rest.m)).toBeCloseTo(0.5, 2);
    }
  });

  it('thruster yaw rate in the full world is much lower at 4 kn than at rest', () => {
    const cfg = boats.yacht80!;
    const yawAfter = (speed: number) => {
      const w = createWorld(cfg, calmEnvironment(), initialBoatState({ x: 0, y: 0 }, 0, speed));
      w.controls.bowThruster = 1;
      for (let i = 0; i < 120 * 3; i++) stepWorld(w);
      return w.boat.r;
    };
    const atRest = yawAfter(0);
    expect(atRest).toBeGreaterThan(0);
    expect(Math.abs(yawAfter(4 * KNOT))).toBeLessThan(0.2 * atRest);
  });

  it('cuts out when hot after maxContinuous, then recovers after cooling', () => {
    const cfg = boats.yacht52!;
    const tc = cfg.bowThruster!;
    const { ctx, m } = makeCtx(cfg);
    ctx.controls.bowThruster = 1;
    let cutAt = -1;
    run(ctx, m, tc.maxContinuous + 10, () => {
      if (cutAt < 0 && ctx.state.act.thrusterCutOut) cutAt = ctx.t;
    });
    expect(cutAt).toBeGreaterThan(tc.maxContinuous - 2);
    expect(cutAt).toBeLessThan(tc.maxContinuous + 2);
    expect(ctx.state.act.bowThrust).toBeLessThan(0.01); // spooled down while still commanded
    expect(m.forces!(ctx)[0]!.fy).toBeCloseTo(0, 0);

    // Still locked out while holding the button; released, it cools and restarts.
    ctx.controls.bowThruster = 0;
    let backAt = -1;
    run(ctx, m, coolTime(tc), () => {
      if (backAt < 0 && !ctx.state.act.thrusterCutOut) backAt = ctx.t;
    });
    expect(backAt).toBeGreaterThan(0);
    expect(ctx.state.act.thrusterHeat).toBeLessThanOrEqual(RESTART_HEAT);
    ctx.controls.bowThruster = 1;
    run(ctx, m, 2);
    expect(ctx.state.act.bowThrust).toBeGreaterThan(0.99);
  });

  it('short bursts do not overheat', () => {
    const cfg = boats.yacht52!;
    const { ctx, m } = makeCtx(cfg);
    for (let i = 0; i < 60; i++) {
      ctx.controls.bowThruster = 1;
      run(ctx, m, 3);
      ctx.controls.bowThruster = 0;
      run(ctx, m, 10);
    }
    expect(ctx.state.act.thrusterCutOut).toBeFalsy();
  });
});
