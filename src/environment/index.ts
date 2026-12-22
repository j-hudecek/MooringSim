// Wind + current fields built from a MapData's specs. Owner: environment stream.
// TODO(environment): PLAN.md §3.7–3.8 — gusts (OU process, seeded Rng),
// shelter wakes, river profile, obstruction eddies, tidal variation, depth grid.

import { RHO_WATER, vec } from '../core/math';
import type { Vec2 } from '../core/math';
import type { CurrentSpec, Environment, MapData } from '../core/types';
import type { Rng } from '../core/rng';

export function createEnvironment(map: Pick<MapData, 'current' | 'wind'>, _rng?: Rng): Environment {
  const w = map.wind;
  // Wind blows FROM fromDirection, so the air moves toward fromDirection + π.
  const windVel = vec(-Math.cos(w.fromDirection) * w.speed, -Math.sin(w.fromDirection) * w.speed);
  return {
    windAt: () => windVel,
    currentAt: (p, t) => evalCurrent(map.current, p, t),
    depthAt: () => Infinity,
    waterDensity: RHO_WATER,
  };
}

/** PLACEHOLDER: uniform only; river/composite fall back to zero or sum. */
export function evalCurrent(spec: CurrentSpec, p: Vec2, t: number): Vec2 {
  switch (spec.kind) {
    case 'uniform':
      return spec.velocity;
    case 'composite':
      return spec.parts.reduce((acc, part) => {
        const c = evalCurrent(part, p, t);
        return vec(acc.x + c.x, acc.y + c.y);
      }, vec());
    case 'river':
      return vec(); // TODO(environment)
  }
}

/** Calm water, no wind — handy for tests. */
export function calmEnvironment(): Environment {
  return createEnvironment({ current: { kind: 'uniform', velocity: vec() }, wind: { fromDirection: 0, speed: 0, gustiness: 0 } });
}
