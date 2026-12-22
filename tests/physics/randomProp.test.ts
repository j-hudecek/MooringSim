import { describe, expect, it } from 'vitest';
import { boats, withRandomProp } from '../../src/boats';
import { createRng } from '../../src/core/rng';

describe('withRandomProp', () => {
  it('is seeded, does not mutate the base config, and yields both hands', () => {
    const base = boats.yacht52!;
    const before = base.propeller.handedness;
    const hands = new Set<string>();
    for (let seed = 1; seed <= 20; seed++) hands.add(withRandomProp(base, createRng(seed)).propeller.handedness);
    expect(hands).toEqual(new Set(['left', 'right']));
    expect(base.propeller.handedness).toBe(before);
    expect(withRandomProp(base, createRng(7)).propeller.handedness).toBe(withRandomProp(base, createRng(7)).propeller.handedness);
  });
});
