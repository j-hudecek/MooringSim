// Mooring objective (PLAN.md §5.4, v1 without lines): the whole hull inside the
// target berth zone, heading within tolerance, and stopped over the ground,
// held for a few seconds.

import { KNOT, bodyToWorld, wrapAngle } from '../core/math';
import type { Berth, BoatConfig, BoatState, MapData, Polygon } from '../core/types';
import type { Vec2 } from '../core/math';

/** Max speed over ground to count as stopped, m/s. */
export const STOPPED_SOG = 0.2 * KNOT;
/** Max yaw rate to count as stopped, rad/s. */
export const STOPPED_YAW = (1 * Math.PI) / 180;
/** Seconds all conditions must hold continuously. */
export const HOLD_SECONDS = 5;

export interface BerthCheck {
  berth: Berth;
  /** Fraction of hull outline points inside the zone, 0..1. */
  insideFraction: number;
  inside: boolean;
  /** Signed heading error, rad. */
  headingError: number;
  headingOk: boolean;
  sog: number;
  stopped: boolean;
}

function pointInPolygon(p: Vec2, poly: Polygon): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]!, b = poly[j]!;
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

export function targetBerth(map: MapData): Berth | null {
  return map.berths.find((b) => b.id === map.targetBerthId) ?? null;
}

export function checkBerth(s: BoatState, cfg: BoatConfig, berth: Berth): BerthCheck {
  let n = 0;
  for (const v of cfg.outline) {
    const w = bodyToWorld(v, s.heading);
    if (pointInPolygon({ x: s.pos.x + w.x, y: s.pos.y + w.y }, berth.zone)) n++;
  }
  const insideFraction = n / cfg.outline.length;
  const headingError = wrapAngle(s.heading - berth.heading);
  const sog = Math.hypot(s.u, s.v);
  return {
    berth,
    insideFraction,
    inside: n === cfg.outline.length,
    headingError,
    headingOk: Math.abs(headingError) <= berth.headingTolerance,
    sog,
    stopped: sog <= STOPPED_SOG && Math.abs(s.r) <= STOPPED_YAW,
  };
}

export interface ObjectiveStatus {
  check: BerthCheck | null;
  /** Seconds all conditions have held. */
  held: number;
  done: boolean;
}

export class MooringObjective {
  private held = 0;
  done = false;
  /** Sim time when the boat was moored. */
  doneAt = 0;

  constructor(private readonly berth: Berth | null) {}

  /** Call once per physics step. */
  update(s: BoatState, cfg: BoatConfig, t: number, dt: number): ObjectiveStatus {
    if (!this.berth) return { check: null, held: 0, done: false };
    const check = checkBerth(s, cfg, this.berth);
    if (!this.done) {
      this.held = check.inside && check.headingOk && check.stopped ? this.held + dt : 0;
      if (this.held >= HOLD_SECONDS) {
        this.done = true;
        this.doneAt = t;
      }
    }
    return { check, held: this.held, done: this.done };
  }
}
