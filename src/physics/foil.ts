// Shared lifting-surface model for keel and rudder. Owner: physics-core stream.
// PLAN.md §3.3: Helmbold lift slope on the end-plate effective aspect ratio,
// smooth stall that blends into a flat-plate (cross-flow) regime, induced drag.
// Handles every inflow angle, including flow arriving at the trailing edge (astern).

import type { Vec2 } from '../core/math';
import { wrapAngle } from '../core/math';
import type { FoilConfig } from '../core/types';

/** Flat-plate normal-force coefficient at 90° (cross-flow regime). */
export const FLAT_PLATE_CD90 = 1.2;
/** Oswald span efficiency for induced drag. */
export const SPAN_EFFICIENCY = 0.9;
/** Angle (rad) past the stall angle over which attached lift fades into the flat-plate regime. */
export const STALL_BLEND = 0.3;

const DEFAULT_END_PLATE = 2;
const DEFAULT_PROFILE_DRAG = 0.012;

/** Helmbold lift-curve slope (per rad) for aspect ratio `a`. */
export function helmboldSlope(a: number): number {
  return (2 * Math.PI * a) / (2 + Math.sqrt(a * a + 4));
}

export const effectiveAspectRatio = (f: FoilConfig): number => f.aspectRatio * (f.endPlateFactor ?? DEFAULT_END_PLATE);

export interface FoilOptions {
  /** Include the post-stall flat-plate force. False for the keel, whose cross-flow is already in the hull strips. */
  crossFlow: boolean;
  /** Lift-slope multiplier when flow arrives from the trailing edge. Default 1. */
  reverseEffectiveness?: number;
  /** Stall-angle multiplier when flow arrives from the trailing edge. Default 1. */
  reverseStallFactor?: number;
}

export interface FoilCoefficients {
  cl: number;
  cd: number;
  /** Angle of attack, rad, in (-π, π]. */
  alpha: number;
  /** Weight of the attached-flow regime, 1 = fully attached, 0 = fully stalled. */
  attached: number;
  /** True when the flow arrives from the trailing edge. */
  reversed: boolean;
}

const smoothstep = (t: number): number => {
  const c = t <= 0 ? 0 : t >= 1 ? 1 : t;
  return c * c * (3 - 2 * c);
};

/**
 * Lift and drag coefficients at angle of attack `alpha` (rad, any value).
 * Lift is positive toward the CCW side of the motion direction when the nose is CCW of it.
 */
export function foilCoefficients(alpha: number, f: FoilConfig, opt: FoilOptions): FoilCoefficients {
  const a = wrapAngle(alpha);
  const reversed = Math.abs(a) > Math.PI / 2;
  // Angle relative to whichever edge currently leads.
  const aLead = reversed ? wrapAngle(a - Math.PI) : a;
  const aEff = effectiveAspectRatio(f);
  const slope = helmboldSlope(aEff) * (reversed ? (opt.reverseEffectiveness ?? 1) : 1);
  const stall = f.stallAngle * (reversed ? (opt.reverseStallFactor ?? 1) : 1);
  const attached = 1 - smoothstep((Math.abs(aLead) - stall) / STALL_BLEND);

  const clAtt = slope * aLead;
  const cdInduced = (clAtt * clAtt) / (Math.PI * aEff * SPAN_EFFICIENCY);
  // Flat plate: normal force CD90·sin α, resolved into lift/drag. Symmetric under α → α − π.
  const sn = Math.sin(a);
  const clPlate = FLAT_PLATE_CD90 * sn * Math.cos(a);
  const cdPlate = FLAT_PLATE_CD90 * sn * sn;

  const plate = opt.crossFlow ? 1 - attached : 0;
  const cl = attached * clAtt + plate * clPlate;
  const cd = (f.profileDrag ?? DEFAULT_PROFILE_DRAG) + attached * cdInduced + plate * cdPlate;
  return { cl, cd, alpha: a, attached, reversed };
}

export interface FoilForce extends FoilCoefficients {
  fx: number;
  fy: number;
  /** Inflow speed, m/s. */
  speed: number;
}

/**
 * Body-frame force on a foil moving through the water with velocity `vel` (body frame, m/s),
 * chord line pointing forward at `chordAngle` (rad, body frame), wetted planform `area`.
 */
export function foilForce(vel: Vec2, chordAngle: number, f: FoilConfig, rho: number, opt: FoilOptions, area = f.area): FoilForce {
  const speed = Math.hypot(vel.x, vel.y);
  if (speed < 1e-9) return { fx: 0, fy: 0, cl: 0, cd: 0, alpha: 0, attached: 1, reversed: false, speed: 0 };
  const ex = vel.x / speed;
  const ey = vel.y / speed;
  const c = foilCoefficients(chordAngle - Math.atan2(ey, ex), f, opt);
  const qa = 0.5 * rho * speed * speed * area;
  // Lift along the motion direction rotated +90°, drag against the motion.
  return { ...c, speed, fx: qa * (-c.cl * ey - c.cd * ex), fy: qa * (c.cl * ex - c.cd * ey) };
}
