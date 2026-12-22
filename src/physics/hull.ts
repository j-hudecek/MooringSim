// Hull resistance + strip-theory cross-flow drag. Owner: physics-core stream.
// PLAN.md §3.2–3.3.
//  - Cross-flow: per strip at body x, water-relative transverse velocity
//    v_loc = v + r·x − c_y(x) with the current sampled at the strip, and
//    dY = −½ ρ C_D,cross d(x) v_loc |v_loc| dx, dN = x·dY. The draft profile
//    (shallow bow, deep keel) gives yaw damping, bow blow-off and current-shear torque.
//  - Surge: ITTC-57 friction on the canoe-body wetted area plus a wave-making term
//    R_w = cw · W · Fn⁶ that climbs steeply above Fn ≈ 0.35.
//  - Linear canoe-body sway lift Y = Y_v′·½ρL²|u_r|·v_r and yaw damping
//    N = N_r′·½ρL⁴|u_r|·r (Clarke 1982), which strip cross-flow (quadratic) misses at speed. Keel and rudder lift are in keel.ts/rudder.ts.

import type { Vec2 } from '../core/math';
import { RHO_WATER, bodyToWorld, worldToBody } from '../core/math';
import type { BoatConfig, ForceContribution, PhysicsModel, SimContext } from '../core/types';

export const GRAVITY = 9.81;
/** Kinematic viscosity of water, m²/s (~15 °C). */
export const NU_WATER = 1.19e-6;

export const hydroDefaults = (cfg: BoatConfig) => {
  const h = cfg.hydro ?? {};
  const volume = cfg.mass / RHO_WATER;
  return {
    crossFlowCd: h.crossFlowCd ?? 1.0,
    wettedArea: h.wettedArea ?? 2.6 * Math.sqrt(volume * cfg.lwl),
    formFactor: h.formFactor ?? 1.25,
    waveCoeff: h.waveCoeff ?? 5,
    asternFactor: h.asternFactor ?? 1.3,
    lowSpeedDamping: h.lowSpeedDamping ?? 0.03,
    yawDampingNr: h.yawDampingNr ?? clarkeNr(cfg),
    swayLiftYv: h.swayLiftYv ?? clarkeYv(cfg),
  };
};

/**
 * Linear sway-lift derivative Y_v′ (on ½ρL²U) of the canoe body, Clarke et al. (1982):
 * −Y_v′ / (π(T/L)²) = 1 + 0.4 C_B B/T.
 */
export function clarkeYv(cfg: BoatConfig): number {
  const t = canoeDraft(cfg);
  const l = cfg.lwl;
  const cb = cfg.mass / RHO_WATER / (l * cfg.beam * t);
  return -Math.PI * (t / l) ** 2 * (1 + (0.4 * Math.min(cb, 0.8) * cfg.beam) / t);
}

/** Median strip draft: the canoe body, ignoring the keel and rudder strips. */
export function canoeDraft(cfg: BoatConfig): number {
  const d = cfg.strips.map((s) => s.draft).sort((a, b) => a - b);
  return d.length ? d[Math.floor(d.length / 2)]! : cfg.maxDraft / 3;
}

/**
 * Linear yaw-damping derivative N_r′ (on ½ρL⁴U) of the canoe body, Clarke et al. (1982):
 * −N_r′ / (π(T/L)²) = 1/4 + 0.039 B/T − 0.56 B/L.
 */
export function clarkeNr(cfg: BoatConfig): number {
  const t = canoeDraft(cfg);
  const l = cfg.lwl;
  return -Math.PI * (t / l) ** 2 * (0.25 + (0.039 * cfg.beam) / t - (0.56 * cfg.beam) / l);
}

/** Current at body point (x, 0), in the body frame. */
export function currentAtBody(ctx: SimContext, x: number): Vec2 {
  const { state: s, env, t } = ctx;
  const off = bodyToWorld({ x, y: 0 }, s.heading);
  return worldToBody(env.currentAt({ x: s.pos.x + off.x, y: s.pos.y + off.y }, t), s.heading);
}

/** Water-relative body-frame velocity of body point (x, 0), with the current sampled there. */
export function relativeVelocityAt(ctx: SimContext, x: number): Vec2 {
  const c = currentAtBody(ctx, x);
  const s = ctx.state;
  return { x: s.u - c.x, y: s.v + s.r * x - c.y };
}

/** ITTC-1957 model-ship correlation line. */
export function ittc57(re: number): number {
  const l = Math.log10(Math.max(re, 1e5)) - 2;
  return 0.075 / (l * l);
}

/** Calm-water surge resistance magnitude (N) at water speed `speed` ≥ 0, going ahead. */
export function surgeResistance(speed: number, cfg: BoatConfig, rho = RHO_WATER): number {
  const h = hydroDefaults(cfg);
  const re = (speed * cfg.lwl) / NU_WATER;
  const friction = 0.5 * rho * h.wettedArea * h.formFactor * ittc57(re) * speed * (speed + h.lowSpeedDamping);
  const fn = speed / Math.sqrt(GRAVITY * cfg.lwl);
  const wave = h.waveCoeff * cfg.mass * GRAVITY * fn ** 6;
  return friction + wave;
}

export function hullModel(): PhysicsModel {
  return {
    id: 'hull',
    forces(ctx): ForceContribution[] {
      const { state: s, cfg, env } = ctx;
      const rho = env.waterDensity ?? RHO_WATER;
      const h = hydroDefaults(cfg);
      let fy = 0;
      let n = 0;
      let urSum = 0;
      let len = 0;
      for (const st of cfg.strips) {
        const c = currentAtBody(ctx, st.x);
        const vLoc = s.v + s.r * st.x - c.y;
        const dY = -0.5 * rho * h.crossFlowCd * st.draft * st.dx * vLoc * (Math.abs(vLoc) + h.lowSpeedDamping);
        fy += dY;
        n += st.x * dY;
        urSum += (s.u - c.x) * st.dx;
        len += st.dx;
      }
      const ur = len > 0 ? urSum / len : s.u;
      // Linear (lift-type) yaw damping of the canoe body at speed; the strips cover the low-speed cross-flow.
      // Canoe-body sway lift, applied at midships: its moment is the Munk term in the EOM.
      const c0 = currentAtBody(ctx, 0);
      fy += h.swayLiftYv * 0.5 * rho * cfg.lwl ** 2 * Math.abs(ur) * (s.v - c0.y);
      n += h.yawDampingNr * 0.5 * rho * cfg.lwl ** 4 * Math.abs(ur) * s.r;
      const r = surgeResistance(Math.abs(ur), cfg, rho) * (ur < 0 ? h.asternFactor : 1);
      return [
        { label: 'hull', fx: 0, fy, n },
        { label: 'resistance', fx: -Math.sign(ur) * r, fy: 0, n: 0 },
      ];
    },
  };
}
