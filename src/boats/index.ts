import type { BoatConfig } from '../core/types';
import type { Rng } from '../core/rng';
import { yacht32 } from './yacht32';
import { yacht52 } from './yacht52';
import { yacht80 } from './yacht80';

export const boats: Record<string, BoatConfig> = { yacht32, yacht52, yacht80 };
export { yacht32, yacht52, yacht80 };

/**
 * Return a copy of `cfg` with prop handedness drawn from `rng`.
 * Called once per run; the result must never be shown to the player (PLAN.md §0).
 */
export function withRandomProp(cfg: BoatConfig, rng: Rng): BoatConfig {
  return { ...cfg, propeller: { ...cfg.propeller, handedness: rng.next() < 0.5 ? 'right' : 'left' } };
}
