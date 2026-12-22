// Shared harness for physics validation tests (PLAN.md §8).
import { DEG, KNOT, RHO_WATER, wrapAngle } from '../../src/core/math';
import type { BoatConfig, PhysicsModel, SimContext } from '../../src/core/types';
import { calmEnvironment } from '../../src/environment';
import { defaultModels } from '../../src/physics/models';
import { createWorld, initialBoatState, stepWorld, type World } from '../../src/physics/world';

export { DEG, KNOT };
export const HZ = 120;

/** Installed engine power (hp) per boat, PLAN.md §4. Test-only: used to derive a realistic thrust. */
export const ENGINE_HP: Record<string, number> = { yacht32: 20, yacht52: 110, yacht80: 250 };
/** Bollard pull ≈ 0.1 kN per installed hp (displacement-boat rule of thumb). */
export const bollardThrust = (cfg: BoatConfig): number => 100 * ENGINE_HP[cfg.id]!;
/** Propulsive efficiency used to turn installed power into thrust at speed. */
export const PROPULSIVE_EFF = 0.3;
/** Full-power thrust at water speed u: min(bollard pull, η·P/u). */
export const fullPowerThrust = (cfg: BoatConfig, u: number): number =>
  Math.min(bollardThrust(cfg), (PROPULSIVE_EFF * ENGINE_HP[cfg.id]! * 745.7) / Math.max(u, 0.01));

export type ThrustFn = (w: SimContext) => number;

/**
 * Stand-in for the propulsion stream: a scripted thrust at the prop, with the
 * actuator-disc slipstream speed written to act.propWashSpeed (0 astern).
 */
export function stubPropulsion(thrust: ThrustFn): PhysicsModel {
  return {
    id: 'propulsion',
    update(ctx) {
      const a = ctx.state.act;
      const p = ctx.cfg.propeller;
      const T = thrust(ctx);
      a.propThrust = T;
      a.gear = T > 0 ? 'ahead' : T < 0 ? 'astern' : 'neutral';
      const va = Math.max(0, ctx.state.u * 0.85);
      a.propWashSpeed = T > 0 ? Math.sqrt(va * va + (8 * T) / (RHO_WATER * Math.PI * p.diameter ** 2)) : 0;
    },
    forces(ctx) {
      return [{ label: 'prop', fx: ctx.state.act.propThrust, fy: 0, n: 0 }];
    },
  };
}

/** Default models with propulsion replaced by a scripted thrust. */
export function modelsWithThrust(thrust: ThrustFn): PhysicsModel[] {
  return defaultModels().map((m) => (m.id === 'propulsion' ? stubPropulsion(thrust) : m));
}

export function world(cfg: BoatConfig, opts: { speed?: number; thrust?: ThrustFn; env?: World['env'] } = {}): World {
  const models = opts.thrust ? modelsWithThrust(opts.thrust) : defaultModels();
  return createWorld(cfg, opts.env ?? calmEnvironment(), initialBoatState({ x: 0, y: 0 }, 0, opts.speed ?? 0), models);
}

export function run(w: World, seconds: number, each?: (w: World) => void): void {
  const n = Math.round(seconds * HZ);
  for (let i = 0; i < n; i++) {
    stepWorld(w);
    each?.(w);
  }
}

/** Tracks unwrapped heading change. */
export function headingTracker(w: World) {
  let last = w.boat.heading;
  let total = 0;
  return {
    update() {
      total += wrapAngle(w.boat.heading - last);
      last = w.boat.heading;
    },
    get total() {
      return total;
    },
  };
}
