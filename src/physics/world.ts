// Fixed-step world integrator. Owner: physics-core stream.
// Integrates the 3-DOF manoeuvring equations with added mass, Munk moment and
// current-relative added-mass terms (PLAN.md §3.1–3.2).

import { bodyToWorld, worldToBody, wrapAngle } from '../core/math';
import type { BodyForce, BoatConfig, BoatState, Controls, Environment, ForceContribution, PhysicsModel, SimContext } from '../core/types';
import { neutralControls } from '../core/types';
import type { ContactState } from './contact';
import { createContactState, resolveContacts } from './contact';
import type { LineState } from './lines';
import { createLineState, linesModel } from './lines';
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
  /** Collisions with the map (empty collider list when there is no map). */
  contacts: ContactState;
  /** Mooring lines made fast ashore (empty unless the game adds some). */
  lines: LineState;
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

export function createWorld(
  cfg: BoatConfig,
  env: Environment,
  boat = initialBoatState(),
  models = defaultModels(),
  contacts: ContactState = createContactState(null),
): World {
  const lines = createLineState();
  return { t: 0, boat, cfg, env, controls: neutralControls(), models: [...models, linesModel(lines)], lastForces: [], contacts, lines };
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
  const m = cfg.mass;
  const ax = m * cfg.addedMass.surge; // added mass m_x
  const ay = m * cfg.addedMass.sway; // added mass m_y
  const mx = m + ax;
  const my = m + ay;
  const iz = cfg.inertiaZ * (1 + cfg.addedMass.yaw);

  // Rigid-body inertia acts on ground velocity, added mass on water-relative
  // velocity (Fossen). With the current c (body frame, sampled at the reference
  // point, assumed steady in the world frame so dc_body/dt = (r·c_y, −r·c_x)):
  //   (m+m_x) u̇ = X + (m+m_y) v r − (m_y−m_x) r c_y
  //   (m+m_y) v̇ = Y − (m+m_x) u r − (m_y−m_x) r c_x
  //   (I+J)   ṙ = N − (m_y−m_x) u_r v_r          (Munk moment)
  // A boat at rest in the water then drifts exactly with the current, even while turning.
  const c = worldToBody(w.env.currentAt(s.pos, w.t), s.heading);
  const ur = s.u - c.x;
  const vr = s.v - c.y;
  const du = (F.fx + my * s.v * s.r - (ay - ax) * s.r * c.y) / mx;
  const dv = (F.fy - mx * s.u * s.r - (ay - ax) * s.r * c.x) / my;
  const dr = (F.n - (ay - ax) * ur * vr) / iz;

  // Semi-implicit Euler: velocities first, then positions with the new velocities.
  // Hydrodynamic time constants are ≳ 0.3 s, far above dt = 1/120 s, so no
  // sub-stepping is needed here; stiff contacts/lines should sub-step themselves.
  s.u += du * dt;
  s.v += dv * dt;
  s.r += dr * dt;

  s.heading = wrapAngle(s.heading + s.r * dt);
  const vw = bodyToWorld({ x: s.u, y: s.v }, s.heading);
  s.pos.x += vw.x * dt;
  s.pos.y += vw.y * dt;

  resolveContacts(s, cfg, w.contacts, w.t);

  w.t += dt;
}
