// Bow/stern tunnel thrusters. Owner: propulsion stream. PLAN.md §3.6.
//
// - Command: proportional thrusters follow the stick; on/off thrusters give
//   full thrust once the stick passes ON_THRESHOLD.
// - Spool-up: first-order lag with spoolTau toward the command (act.bowThrust /
//   act.sternThrust hold the spooled output, −1..1).
// - Speed fade: effectiveness falls linearly to 0 at |u_r| = fadeSpeed.
// - Heat: one shared motor-heat state act.thrusterHeat, 0..1. Full output heats
//   it to 1 in maxContinuous s; idle cools it from 1 to 0 in coolTime s. At 1 the
//   thrusters cut out (act.thrusterCutOut) until it has cooled to RESTART_HEAT.
//
// Sign: +1 output pushes that end of the boat to port (+y body force).

import { add, bodyToWorld, clamp, worldToBody } from '../core/math';
import type { BoatState, Environment, ForceContribution, PhysicsModel, ThrusterConfig } from '../core/types';

const ON_THRESHOLD = 0.1;
/** Heat a cut-out thruster must cool to before it can run again. */
export const RESTART_HEAT = 0.6;

export const coolTime = (tc: ThrusterConfig): number => tc.coolTime ?? 2 * tc.maxContinuous;

/** Command after on/off quantisation. */
export function thrusterCommand(tc: ThrusterConfig, stick: number): number {
  const s = clamp(stick, -1, 1);
  if (tc.proportional) return s;
  return Math.abs(s) > ON_THRESHOLD ? Math.sign(s) : 0;
}

/** Effectiveness vs water-relative surge: linear to 0 at fadeSpeed. */
export function thrusterFade(tc: ThrusterConfig, ur: number): number {
  return clamp(1 - Math.abs(ur) / tc.fadeSpeed, 0, 1);
}

function surgeThroughWater(state: BoatState, x: number, env: Environment, t: number): number {
  const p = add(state.pos, bodyToWorld({ x, y: 0 }, state.heading));
  return state.u - worldToBody(env.currentAt(p, t), state.heading).x;
}

function thrusterForce(label: string, tc: ThrusterConfig, output: number, ur: number): ForceContribution {
  const fy = output * tc.maxThrust * thrusterFade(tc, ur);
  return { label, fx: 0, fy, n: fy * tc.x, at: { x: tc.x, y: 0 } };
}

export function thrustersModel(): PhysicsModel {
  return {
    id: 'thrusters',
    update({ state, cfg, controls }, dt) {
      const a = state.act;
      const bow = cfg.bowThruster;
      const stern = cfg.sternThruster;
      if (!bow && !stern) return;
      const enabled = !a.thrusterCutOut;

      const spool = (cur: number, tc: ThrusterConfig | undefined, stick: number): number => {
        if (!tc) return 0;
        const cmd = enabled ? thrusterCommand(tc, stick) : 0;
        return cur + (cmd - cur) * Math.min(1, dt / tc.spoolTau);
      };
      a.bowThrust = spool(a.bowThrust, bow, controls.bowThruster);
      a.sternThrust = spool(a.sternThrust, stern, controls.sternThruster);

      // Heat: load = worst duty of the running thrusters, as a fraction of its rated limit.
      let heatRate = 0;
      let coolRate = Infinity;
      let load = 0;
      for (const [tc, out] of [[bow, a.bowThrust], [stern, a.sternThrust]] as const) {
        if (!tc) continue;
        const l = Math.abs(out);
        heatRate = Math.max(heatRate, l / tc.maxContinuous);
        coolRate = Math.min(coolRate, 1 / coolTime(tc));
        load = Math.max(load, l);
      }
      a.thrusterHeat = clamp(a.thrusterHeat + (heatRate - (1 - load) * coolRate) * dt, 0, 1);

      if (a.thrusterHeat >= 1) a.thrusterCutOut = true;
      else if (a.thrusterCutOut && a.thrusterHeat <= RESTART_HEAT) a.thrusterCutOut = false;
    },
    forces({ state, cfg, env, t }) {
      const out: ForceContribution[] = [];
      if (cfg.bowThruster) {
        const ur = surgeThroughWater(state, cfg.bowThruster.x, env, t);
        out.push(thrusterForce('bowThruster', cfg.bowThruster, state.act.bowThrust, ur));
      }
      if (cfg.sternThruster) {
        const ur = surgeThroughWater(state, cfg.sternThruster.x, env, t);
        out.push(thrusterForce('sternThruster', cfg.sternThruster, state.act.sternThrust, ur));
      }
      return out;
    },
  };
}
