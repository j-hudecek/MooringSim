// Aerodynamic windage on hull, rig and furled sails. Owner: environment stream.
// PLAN.md §3.7: apparent wind (wind − boat ground velocity), Blendermann-style
// angle-dependent C_X/C_Y with the centre of effort moving fore/aft with the
// wind angle, plus a small aerodynamic yaw damping term.

import { RHO_AIR, bodyToWorld, worldToBody } from '../core/math';
import type { Vec2 } from '../core/math';
import type { ForceContribution, PhysicsModel, WindageConfig } from '../core/types';

export const WINDAGE_DEFAULTS = {
  /** Lateral drag coefficient in beam wind (hull + rig + furled sails). */
  cdLateral: 0.95,
  /** Longitudinal drag coefficient in head wind, on frontal area. */
  cdFront: 0.7,
  /** CE travel fore/aft with wind angle, fraction of LOA. */
  ceShift: 0.18,
  /** Blendermann cross-force parameter δ: how much oblique winds exceed the cos/sin law. */
  delta: 0.6,
};

/**
 * Wind angle off the bow, γ ∈ (−π, π]: the direction the wind comes FROM,
 * relative to the bow. 0 = head wind, +π/2 = from port, ±π = from astern.
 * @param apparent body-frame air velocity relative to the boat (where the air moves to)
 */
export function windAngleOffBow(apparent: Vec2): number {
  return Math.atan2(-apparent.y, -apparent.x);
}

/** Body x of the windage centre of effort for wind angle γ. */
export function windageCeX(w: WindageConfig, loa: number, gamma: number): number {
  return w.ceX + (w.ceShift ?? WINDAGE_DEFAULTS.ceShift) * loa * Math.cos(gamma);
}

/**
 * Windage force (body frame, about midships) for a given apparent wind.
 * @param apparent body-frame air velocity relative to the boat, m/s
 * @param r yaw rate, rad/s (for aerodynamic yaw damping)
 */
export function windageForce(w: WindageConfig, loa: number, apparent: Vec2, r = 0, rho = RHO_AIR): ForceContribution {
  const cdY = w.cdLateral ?? WINDAGE_DEFAULTS.cdLateral;
  const cdX = w.cdFront ?? WINDAGE_DEFAULTS.cdFront;
  const v2 = apparent.x * apparent.x + apparent.y * apparent.y;
  const q = 0.5 * rho * v2;
  const gamma = windAngleOffBow(apparent);
  const cg = Math.cos(gamma);
  const sg = Math.sin(gamma);

  // Blendermann (1994) form: forces exceed the pure cos/sin law at oblique angles
  // when the longitudinal coefficient (on side area) is smaller than the lateral.
  const cdXonSide = (cdX * w.frontArea) / w.sideArea;
  const s2 = Math.sin(2 * gamma);
  const den = 1 - (WINDAGE_DEFAULTS.delta / 2) * (1 - cdXonSide / cdY) * s2 * s2;

  const fx = (-q * w.frontArea * cdX * cg) / den;
  const fy = (-q * w.sideArea * cdY * sg) / den;
  const xCe = windageCeX(w, loa, gamma);

  // Rotating through still air: each length element of side profile sees a
  // cross-flow r·x. ∫ x · ½ρ C h (r x)|r x| dx over ±L/2 = ½ρ C h r|r| L⁴/32.
  const h = w.sideArea / loa;
  const nDamp = -0.5 * rho * cdY * h * r * Math.abs(r) * (loa ** 4 / 32);

  return { label: 'wind', fx, fy, n: fy * xCe + nDamp, at: { x: xCe, y: 0 } };
}

export function windageModel(): PhysicsModel {
  return {
    id: 'windage',
    forces({ state: s, cfg, env, t }) {
      const wind = env.windAt(s.pos, t);
      const ground = bodyToWorld({ x: s.u, y: s.v }, s.heading);
      const apparent = worldToBody({ x: wind.x - ground.x, y: wind.y - ground.y }, s.heading);
      return [windageForce(cfg.windage, cfg.loa, apparent, s.r)];
    },
  };
}
