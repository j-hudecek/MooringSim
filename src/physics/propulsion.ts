// Engine, gearbox, propeller, prop wash, prop walk. Owner: propulsion stream.
// PLAN.md §3.5.
//
// Gearbox: single lever with a detent deadband around neutral. A gear engages
// only after `engine.gearDelay` s in neutral (act.gearTimer). Leaving a gear is
// refused while |shaftRps| > maxShiftRps: the throttle closes to idle first and
// the gearbox disengages once the engine has spun down.
//
// Thrust: T = ρ n² D⁴ K_T(J) · η, with a linear K_T(J) through kt0 at J = 0 and
// zero at ktZeroJ (≈ P/D), advance speed V_a = u_r (1 − w) from water-relative
// surge at the prop (current sampled there). η = asternEfficiency when astern.
//
// Wash: actuator disc V_wash = √(V_a² + 8T/(ρπD²)) (the full slipstream speed,
// advance included) when thrust is ahead; 0 astern, as the wash flows away from
// the rudder.
//
// Walk: lateral force k_walk |T| / (1 + (u_r/u₀)²) at propeller.x. RH astern
// pushes the stern to port (+y body), ahead the opposite; LH mirrors.

import { add, bodyToWorld, clamp, worldToBody } from '../core/math';
import type { BoatConfig, BoatState, Environment, ForceContribution, Gear, PhysicsModel } from '../core/types';

/** Lever travel either side of neutral that is still neutral (the detent). */
export const LEVER_DEADBAND = 0.05;
const DEFAULT_WAKE = 0.15;
const DEFAULT_KT_ZERO_J = 0.9;
/** K_T(J) clamp: no more than this × kt0 (crash-stop quadrant), no less than −0.5 × kt0 (windmilling). */
const KT_MAX_FACTOR = 1.3;
const KT_MIN_FACTOR = -0.5;

export const maxShiftRps = (cfg: BoatConfig): number => cfg.engine.maxShiftRps ?? 1.3 * cfg.engine.idleRps;

/** Gear the lever asks for. */
export function leverGear(lever: number): Gear {
  return lever > LEVER_DEADBAND ? 'ahead' : lever < -LEVER_DEADBAND ? 'astern' : 'neutral';
}

/** Throttle 0..1 beyond the detent. */
export function leverThrottle(lever: number): number {
  return clamp((Math.abs(lever) - LEVER_DEADBAND) / (1 - LEVER_DEADBAND), 0, 1);
}

/** Thrust coefficient vs advance ratio (J measured along the thrust direction). */
export function thrustCoefficient(cfg: BoatConfig, J: number): number {
  const p = cfg.propeller;
  const j0 = p.ktZeroJ ?? DEFAULT_KT_ZERO_J;
  return clamp(p.kt0 * (1 - J / j0), KT_MIN_FACTOR * p.kt0, KT_MAX_FACTOR * p.kt0);
}

/** Water-relative surge speed at the propeller (m/s). */
export function surgeThroughWaterAtProp(state: BoatState, cfg: BoatConfig, env: Environment, t: number): number {
  const propWorld = add(state.pos, bodyToWorld({ x: cfg.propeller.x, y: 0 }, state.heading));
  const c = worldToBody(env.currentAt(propWorld, t), state.heading);
  return state.u - c.x;
}

/** Propeller thrust (N, + ahead) and slipstream speed for a given shaft speed and water-relative surge. */
export function propellerThrust(cfg: BoatConfig, rho: number, n: number, ur: number): { thrust: number; wash: number } {
  if (n === 0) return { thrust: 0, wash: 0 };
  const p = cfg.propeller;
  const D = p.diameter;
  const va = ur * (1 - (p.wakeFraction ?? DEFAULT_WAKE));
  const dir = Math.sign(n);
  const J = (va * dir) / (Math.abs(n) * D);
  const eff = dir > 0 ? 1 : p.asternEfficiency;
  const thrust = dir * rho * n * n * D ** 4 * thrustCoefficient(cfg, J) * eff;
  const wash = thrust > 0 ? Math.sqrt(va * va + (8 * thrust) / (rho * Math.PI * D * D)) : 0;
  return { thrust, wash };
}

/** Prop-walk fade with speed through the water: 1 / (1 + (u/u₀)²). */
export function walkFade(cfg: BoatConfig, ur: number): number {
  const q = ur / cfg.propeller.walkFadeSpeed;
  return 1 / (1 + q * q);
}

/** Lateral prop-walk force (N, body +y = port) at the propeller. */
export function propWalkForce(cfg: BoatConfig, gear: Gear, thrust: number, ur: number): number {
  if (gear === 'neutral' || thrust === 0) return 0;
  const p = cfg.propeller;
  const hand = p.handedness === 'right' ? 1 : -1;
  // RH astern → stern to port (+y); ahead the paddle-wheel effect reverses.
  const dir = gear === 'astern' ? hand : -hand;
  const k = gear === 'astern' ? p.walkAstern : p.walkAhead;
  return dir * k * Math.abs(thrust) * walkFade(cfg, ur);
}

export function propulsionModel(): PhysicsModel {
  return {
    id: 'propulsion',
    update({ state, cfg, env, controls, t }, dt) {
      const a = state.act;
      const e = cfg.engine;
      const want = leverGear(controls.lever);

      // ── Gearbox ──
      if (a.gear !== 'neutral' && want !== a.gear) {
        // Disengage only once the engine is back near idle.
        if (Math.abs(a.shaftRps) <= maxShiftRps(cfg)) {
          a.gear = 'neutral';
          a.gearTimer = 0;
        }
      } else if (a.gear === 'neutral') {
        a.gearTimer += dt;
        if (want !== 'neutral' && a.gearTimer >= e.gearDelay) {
          a.gear = want;
          a.gearTimer = 0;
          // Clutch couples the shaft to the idling engine.
          a.shaftRps = (want === 'ahead' ? 1 : -1) * Math.max(e.idleRps, Math.abs(a.shaftRps));
        }
      }

      // ── RPM (first-order lag) ──
      const k = Math.min(1, dt / e.rpmTau);
      if (a.gear === 'neutral') {
        a.shaftRps += (0 - a.shaftRps) * k; // shaft freewheels down
      } else {
        const dir = a.gear === 'ahead' ? 1 : -1;
        const throttle = want === a.gear ? leverThrottle(controls.lever) : 0; // pending shift → idle
        const target = e.idleRps + (e.maxRps - e.idleRps) * throttle;
        const mag = Math.abs(a.shaftRps) + (target - Math.abs(a.shaftRps)) * k;
        a.shaftRps = dir * Math.max(e.idleRps, mag);
      }

      // ── Thrust and wash ──
      const ur = surgeThroughWaterAtProp(state, cfg, env, t);
      const { thrust, wash } = propellerThrust(cfg, env.waterDensity, a.shaftRps, ur);
      a.propThrust = thrust;
      a.propWashSpeed = wash;
    },
    forces({ state, cfg, env, t }): ForceContribution[] {
      const a = state.act;
      const at = { x: cfg.propeller.x, y: 0 };
      const ur = surgeThroughWaterAtProp(state, cfg, env, t);
      const fy = propWalkForce(cfg, a.gear, a.propThrust, ur);
      return [
        { label: 'prop', fx: a.propThrust, fy: 0, n: 0, at },
        { label: 'propwalk', fx: 0, fy, n: cfg.propeller.x * fy, at },
      ];
    },
  };
}
