// Rudder actuator + hydrodynamic force. Owner: physics-core stream.
// PLAN.md §3.4. The rudder is a foil (foil.ts) at cfg.rudder.x. Its area is split:
//  - washFraction of it sits in the prop slipstream and sees an axial inflow of
//    max(u_r, act.propWashSpeed) (propWashSpeed = total slipstream speed, 0 astern);
//  - the rest sees the boat's water-relative velocity at the rudder.
// Going astern the flow arrives at the trailing edge: the foil model then applies
// reverseEffectiveness to the lift slope and an earlier stall (reverseStallFactor).

import { RHO_WATER, approach } from '../core/math';
import type { ForceContribution, PhysicsModel, RudderConfig } from '../core/types';
import { foilForce, type FoilOptions } from './foil';
import { relativeVelocityAt } from './hull';

const DEFAULT_REVERSE_STALL = 0.6;

export const rudderFoilOptions = (r: RudderConfig): FoilOptions => ({
  crossFlow: true,
  reverseEffectiveness: r.reverseEffectiveness,
  reverseStallFactor: r.reverseStallFactor ?? DEFAULT_REVERSE_STALL,
});

export function rudderModel(): PhysicsModel {
  return {
    id: 'rudder',
    update({ state, cfg, controls }, dt) {
      // Rate-limited slew toward wheel target.
      const target = controls.wheel * cfg.rudder.maxAngle;
      state.act.rudderAngle = approach(state.act.rudderAngle, target, cfg.rudder.rate * dt);
    },
    forces(ctx): ForceContribution[] {
      const { state: s, cfg, env } = ctx;
      const r = cfg.rudder;
      const rho = env.waterDensity ?? RHO_WATER;
      const opt = rudderFoilOptions(r);
      // +δ = trailing edge to port, so the forward-pointing chord is at −δ.
      const chord = -s.act.rudderAngle;
      const vr = relativeVelocityAt(ctx, r.x);

      const wash = Math.max(0, s.act.propWashSpeed);
      const washArea = wash > 0 ? r.area * r.washFraction : 0;
      const free = foilForce(vr, chord, r, rho, opt, r.area - washArea);
      let fx = free.fx;
      let fy = free.fy;
      if (washArea > 0) {
        const w = foilForce({ x: Math.max(vr.x, wash), y: vr.y }, chord, r, rho, opt, washArea);
        // The rudder cannot deflect more momentum than the slipstream carries (flux ≈ thrust).
        const mag = Math.hypot(w.fx, w.fy);
        const cap = Math.abs(s.act.propThrust);
        const k = mag > cap && cap > 0 ? cap / mag : 1;
        fx += w.fx * k;
        fy += w.fy * k;
      }
      return [{ label: 'rudder', fx, fy, n: r.x * fy, at: { x: r.x, y: 0 } }];
    },
  };
}
