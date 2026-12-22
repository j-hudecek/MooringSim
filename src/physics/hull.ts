// Hull resistance + strip-theory cross-flow drag. Owner: physics-core stream.
// TODO(physics-core): PLAN.md §3.3 — per-strip relative velocity using local
// current (env.currentAt per strip), cross-flow drag with draft profile,
// ITTC-57 friction + wave-making surge resistance.

import { RHO_WATER, worldToBody } from '../core/math';
import type { PhysicsModel } from '../core/types';

export function hullModel(): PhysicsModel {
  return {
    id: 'hull',
    forces({ state: s, cfg, env, t }) {
      // PLACEHOLDER: lumped quadratic drag on water-relative velocity.
      const c = worldToBody(env.currentAt(s.pos, t), s.heading);
      const ur = s.u - c.x;
      const vr = s.v - c.y;
      const rho = env.waterDensity ?? RHO_WATER;
      const fx = -0.5 * rho * 0.4 * ur * Math.abs(ur);
      const fy = -0.5 * rho * cfg.lwl * cfg.maxDraft * 0.6 * vr * Math.abs(vr);
      const n = -0.5 * rho * cfg.maxDraft * (cfg.lwl ** 4 / 32) * s.r * Math.abs(s.r) - 2000 * s.r;
      return [{ label: 'hull', fx, fy, n }];
    },
  };
}
