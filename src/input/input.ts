// Combines input sources into the world's Controls. Owner: render-ui stream.

import { clamp } from '../core/math';
import type { Controls } from '../core/types';

export interface InputSource {
  /** Mutate controls for one fixed step. Thruster commands are additive. */
  apply(c: Controls, dt: number): void;
}

export class InputManager {
  constructor(readonly sources: InputSource[]) {}

  apply(c: Controls, dt: number): void {
    c.bowThruster = 0;
    c.sternThruster = 0;
    for (const s of this.sources) s.apply(c, dt);
    c.wheel = clamp(c.wheel, -1, 1);
    c.lever = clamp(c.lever, -1, 1);
    c.bowThruster = clamp(c.bowThruster, -1, 1);
    c.sternThruster = clamp(c.sternThruster, -1, 1);
  }
}
