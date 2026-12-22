// Seeded Ornstein–Uhlenbeck process sampled lazily on a fixed time grid.
// Samples are generated strictly in order from the Rng, so the value at a given
// time depends only on the seed, never on when or how often it was queried.

import type { Rng } from '../core/rng';

export class OuSeries {
  private readonly values: number[] = [];
  private readonly decay: number;
  private readonly kick: number;

  /**
   * @param tau   correlation time, s
   * @param sigma stationary standard deviation
   * @param dt    grid spacing, s (values are linearly interpolated between samples)
   */
  constructor(
    private readonly rng: Rng,
    tau: number,
    sigma: number,
    private readonly dt = 0.5,
  ) {
    this.decay = Math.exp(-dt / tau);
    this.kick = sigma * Math.sqrt(1 - this.decay * this.decay);
    // Start from the stationary distribution so there is no warm-up transient.
    this.values.push(sigma * rng.normal());
  }

  at(t: number): number {
    const x = Math.max(0, t) / this.dt;
    const i = Math.floor(x);
    this.ensure(i + 1);
    const f = x - i;
    return this.values[i]! * (1 - f) + this.values[i + 1]! * f;
  }

  private ensure(i: number): void {
    const v = this.values;
    while (v.length <= i) v.push(v[v.length - 1]! * this.decay + this.kick * this.rng.normal());
  }
}
