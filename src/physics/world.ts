// Fixed-step world integrator. Owner: physics-core stream.
// Integrates the 3-DOF manoeuvring equations with added mass (PLAN.md §3.1).

import { bodyToWorld, wrapAngle } from '../core/math';
import type { BodyForce, BoatConfig, BoatState, Controls, Environment, ForceContribution, PhysicsModel, SimContext } from '../core/types';
import { neutralControls } from '../core/types';
import { defaultModels } from './models';

export const PHYSICS_DT = 1 / 120;

export interface World {
  t: number;
  boat: BoatState;
  cfg: BoatConfig;
  env: Environment;
  controls: Controls;
  models: PhysicsModel[];
  /** Force breakdown from the last step, for the debug overlay. */
  lastForces: ForceContribution[];
}

export function initialBoatState(pos = { x: 0, y: 0 }, heading = 0, speed = 0): BoatState {
  return {
    pos: { ...pos },
    heading,
    u: speed,
    v: 0,
    r: 0,
    act: {
      rudderAngle: 0,
      gear: 'neutral',
      gearTimer: 0,
      shaftRps: 0,
      propThrust: 0,
      propWashSpeed: 0,
      bowThrust: 0,
      sternThrust: 0,
      thrusterHeat: 0,
    },
  };
}

export function createWorld(cfg: BoatConfig, env: Environment, boat = initialBoatState(), models = defaultModels()): World {
  return { t: 0, boat, cfg, env, controls: neutralControls(), models, lastForces: [] };
}

export function sumForces(list: BodyForce[]): BodyForce {
  const s = { fx: 0, fy: 0, n: 0 };
  for (const f of list) {
    s.fx += f.fx;
    s.fy += f.fy;
    s.n += f.n;
  }
  return s;
}

/** Advance the world by exactly one fixed step. Deterministic. */
export function stepWorld(w: World, dt = PHYSICS_DT): void {
  const ctx: SimContext = { state: w.boat, cfg: w.cfg, env: w.env, controls: w.controls, t: w.t };

  w.env.step?.(dt);
  for (const m of w.models) m.update?.(ctx, dt);

  const forces: ForceContribution[] = [];
  for (const m of w.models) if (m.forces) forces.push(...m.forces(ctx));
  w.lastForces = forces;
  const F = sumForces(forces);

  const { cfg, boat: s } = w;
  const mx = cfg.mass * (1 + cfg.addedMass.surge);
  const my = cfg.mass * (1 + cfg.addedMass.sway);
  const iz = cfg.inertiaZ * (1 + cfg.addedMass.yaw);

  // Semi-implicit Euler: velocities first, then positions with the new velocities.
  const du = (F.fx + my * s.v * s.r) / mx;
  const dv = (F.fy - mx * s.u * s.r) / my;
  const dr = F.n / iz;
  s.u += du * dt;
  s.v += dv * dt;
  s.r += dr * dt;

  s.heading = wrapAngle(s.heading + s.r * dt);
  const vw = bodyToWorld({ x: s.u, y: s.v }, s.heading);
  s.pos.x += vw.x * dt;
  s.pos.y += vw.y * dt;

  w.t += dt;
}
