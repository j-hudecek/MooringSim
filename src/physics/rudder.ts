// Rudder actuator + hydrodynamic force. Owner: physics-core stream.
// TODO(physics-core): PLAN.md §3.4 — inflow = boat speed + act.propWashSpeed
// (ahead), reduced reverse-flow lift astern, stall, force applied at cfg.rudder.x.

import { approach } from '../core/math';
import type { PhysicsModel } from '../core/types';

export function rudderModel(): PhysicsModel {
  return {
    id: 'rudder',
    update({ state, cfg, controls }, dt) {
      // Rate-limited slew toward wheel target (already final behaviour).
      const target = controls.wheel * cfg.rudder.maxAngle;
      state.act.rudderAngle = approach(state.act.rudderAngle, target, cfg.rudder.rate * dt);
    },
    forces({ state: s, cfg }) {
      // PLACEHOLDER: lift ∝ (u + wash)² · angle. Replace with foil model.
      const vIn = Math.max(0, s.u) + s.act.propWashSpeed;
      const fy = 0.5 * 1025 * cfg.rudder.area * 3 * s.act.rudderAngle * vIn * vIn;
      return [{ label: 'rudder', fx: 0, fy, n: fy * cfg.rudder.x, at: { x: cfg.rudder.x, y: 0 } }];
    },
  };
}
