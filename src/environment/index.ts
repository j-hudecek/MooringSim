// Wind + current fields built from a MapData's specs. Owner: environment stream.
// PLAN.md §3.7–3.8. Depth grid (§3.9) is still a stretch goal: depthAt = ∞.
//
// Both fields are pure functions of (p, t) for a given seed, so step() is not
// needed and rendering may sample any time without disturbing the physics.

import { RHO_WATER, vec } from '../core/math';
import { createRng, type Rng } from '../core/rng';
import type { Environment, MapData, Polygon } from '../core/types';
import { CurrentField, type WakeTuning } from './current';
import { circlePolygon } from './geometry';
import { WindField, type WindTuning } from './wind';

export { evalCurrent, riverCurrent, CurrentField, M2_PERIOD } from './current';
export { WindField, MAX_DIRECTION_DEVIATION } from './wind';

export type EnvironmentMap = Pick<MapData, 'current' | 'wind'> &
  Partial<Pick<MapData, 'seed' | 'pontoons' | 'quays' | 'piles'>>;

export interface EnvironmentOptions {
  wind?: Partial<WindTuning>;
  wake?: Partial<WakeTuning>;
  /** Cast slack-water wakes behind pontoons, quays and piles (default true). */
  obstructionWakes?: boolean;
  waterDensity?: number;
}

export function createEnvironment(map: EnvironmentMap, rng?: Rng, opts: EnvironmentOptions = {}): Environment {
  const r = rng ?? createRng(map.seed ?? 1);
  const wind = new WindField(map.wind, r.fork('wind'), opts.wind);
  const obstructions: Polygon[] =
    opts.obstructionWakes === false
      ? []
      : [...(map.pontoons ?? []), ...(map.quays ?? []), ...(map.piles ?? []).map((p) => circlePolygon(p.pos, p.radius))];
  const current = new CurrentField(map.current, obstructions, opts.wake);
  return {
    windAt: (p, t) => wind.windAt(p, t),
    currentAt: (p, t) => current.at(p, t),
    depthAt: () => Infinity,
    waterDensity: opts.waterDensity ?? RHO_WATER,
    gustPatches: (t, region) => wind.gustPatches(t, region),
  };
}

/** Calm water, no wind — handy for tests. */
export function calmEnvironment(): Environment {
  return createEnvironment({ current: { kind: 'uniform', velocity: vec() }, wind: { fromDirection: 0, speed: 0, gustiness: 0 } });
}
