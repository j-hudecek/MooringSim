// Keel as a low-aspect-ratio foil. Owner: physics-core stream.
// PLAN.md §3.3: lift at small drift angles from the shared foil model. The
// post-stall cross-flow force is NOT added here: the keel's draft is part of
// the hull strips (hull.ts), which supply the flat-plate regime, so a boat
// crabbing sideways behaves like a plate, not a wing.

import { RHO_WATER } from '../core/math';
import type { ForceContribution, PhysicsModel } from '../core/types';
import { foilForce } from './foil';
import { relativeVelocityAt } from './hull';

export function keelModel(): PhysicsModel {
  return {
    id: 'keel',
    forces(ctx): ForceContribution[] {
      const k = ctx.cfg.keel;
      const rho = ctx.env.waterDensity ?? RHO_WATER;
      const f = foilForce(relativeVelocityAt(ctx, k.x), 0, k, rho, { crossFlow: false });
      return [{ label: 'keel', fx: f.fx, fy: f.fy, n: k.x * f.fy, at: { x: k.x, y: 0 } }];
    },
  };
}
