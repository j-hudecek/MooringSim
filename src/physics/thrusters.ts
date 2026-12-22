// Bow/stern tunnel thrusters. Owner: propulsion stream.
// TODO(propulsion): PLAN.md §3.6 — spool-up, on/off vs proportional,
// speed fade, heat model with cut-out (act.thrusterHeat).

import type { PhysicsModel } from '../core/types';

export function thrustersModel(): PhysicsModel {
  return {
    id: 'thrusters',
    update({ state, cfg, controls }) {
      // PLACEHOLDER: instant response.
      state.act.bowThrust = cfg.bowThruster ? controls.bowThruster : 0;
      state.act.sternThrust = cfg.sternThruster ? controls.sternThruster : 0;
    },
    forces({ state, cfg }) {
      const out = [];
      if (cfg.bowThruster) {
        const fy = state.act.bowThrust * cfg.bowThruster.maxThrust;
        out.push({ label: 'bowThruster', fx: 0, fy, n: fy * cfg.bowThruster.x, at: { x: cfg.bowThruster.x, y: 0 } });
      }
      if (cfg.sternThruster) {
        const fy = state.act.sternThrust * cfg.sternThruster.maxThrust;
        out.push({ label: 'sternThruster', fx: 0, fy, n: fy * cfg.sternThruster.x, at: { x: cfg.sternThruster.x, y: 0 } });
      }
      return out;
    },
  };
}
