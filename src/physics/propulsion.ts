// Engine, gearbox, propeller, prop wash, prop walk. Owner: propulsion stream.
// TODO(propulsion): PLAN.md §3.5 — gear-shift delay via act.gearTimer,
// first-order RPM lag, K_T(J) thrust, astern efficiency, actuator-disc wash
// speed → act.propWashSpeed, prop walk lateral force (handedness, fade with speed).

import type { PhysicsModel } from '../core/types';

export function propulsionModel(): PhysicsModel {
  return {
    id: 'propulsion',
    update({ state, cfg, controls }, dt) {
      // PLACEHOLDER: instant gear, lagged rps, thrust ∝ rps².
      const a = state.act;
      a.gear = controls.lever > 0.05 ? 'ahead' : controls.lever < -0.05 ? 'astern' : 'neutral';
      const target = a.gear === 'neutral' ? 0 : controls.lever * cfg.engine.maxRps;
      a.shaftRps += (target - a.shaftRps) * Math.min(1, dt / cfg.engine.rpmTau);
      const p = cfg.propeller;
      const n = a.shaftRps;
      const eff = n >= 0 ? 1 : p.asternEfficiency;
      a.propThrust = Math.sign(n) * 1025 * n * n * p.diameter ** 4 * p.kt0 * eff;
      const discArea = (Math.PI * p.diameter ** 2) / 4;
      a.propWashSpeed = a.propThrust > 0 ? Math.sqrt((2 * a.propThrust) / (1025 * discArea)) : 0;
    },
    forces({ state, cfg }) {
      return [{ label: 'prop', fx: state.act.propThrust, fy: 0, n: 0, at: { x: cfg.propeller.x, y: 0 } }];
    },
  };
}
