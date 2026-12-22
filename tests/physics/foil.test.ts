import { describe, expect, it } from 'vitest';
import { DEG, RHO_WATER } from '../../src/core/math';
import type { FoilConfig } from '../../src/core/types';
import { FLAT_PLATE_CD90, foilCoefficients, foilForce, helmboldSlope } from '../../src/physics/foil';

const keel: FoilConfig = { x: 0, area: 2, aspectRatio: 1.2, stallAngle: 18 * DEG };

describe('foil model', () => {
  it('Helmbold slope tends to 2π at large AR and πA/2 at small AR', () => {
    expect(helmboldSlope(1000)).toBeCloseTo(2 * Math.PI, 1);
    expect(helmboldSlope(0.01) / ((Math.PI * 0.01) / 2)).toBeCloseTo(1, 2);
    expect(helmboldSlope(2.4)).toBeGreaterThan(helmboldSlope(1.2));
  });

  it('uses the end-plate effective aspect ratio (default ×2)', () => {
    const c = foilCoefficients(2 * DEG, keel, { crossFlow: true });
    expect(c.cl / (2 * DEG)).toBeCloseTo(helmboldSlope(2.4), 6);
  });

  it('is antisymmetric in lift and symmetric in drag', () => {
    const a = foilCoefficients(10 * DEG, keel, { crossFlow: true });
    const b = foilCoefficients(-10 * DEG, keel, { crossFlow: true });
    expect(a.cl).toBeCloseTo(-b.cl, 12);
    expect(a.cd).toBeCloseTo(b.cd, 12);
    expect(a.cd).toBeGreaterThan(foilCoefficients(0, keel, { crossFlow: true }).cd); // induced drag
  });

  it('stalls into the flat-plate regime', () => {
    const peak = foilCoefficients(keel.stallAngle, keel, { crossFlow: true });
    const deep = foilCoefficients(45 * DEG, keel, { crossFlow: true });
    expect(deep.attached).toBe(0);
    expect(deep.cl).toBeCloseTo(FLAT_PLATE_CD90 * 0.5, 6);
    expect(deep.cl).toBeLessThan(peak.cl);
    const beam = foilCoefficients(90 * DEG, keel, { crossFlow: true });
    expect(beam.cl).toBeCloseTo(0, 9);
    expect(beam.cd).toBeGreaterThan(FLAT_PLATE_CD90);
    // Without cross-flow (keel: the hull strips carry it) a sideways foil makes no lift.
    expect(foilCoefficients(90 * DEG, keel, { crossFlow: false }).cl).toBeCloseTo(0, 9);
  });

  it('is weaker and stalls earlier with flow from the trailing edge', () => {
    const opt = { crossFlow: true, reverseEffectiveness: 0.5, reverseStallFactor: 0.6 };
    const fwd = foilCoefficients(5 * DEG, keel, opt);
    const rev = foilCoefficients(Math.PI + 5 * DEG, keel, opt);
    expect(rev.reversed).toBe(true);
    expect(Math.abs(rev.cl)).toBeCloseTo(0.5 * Math.abs(fwd.cl), 6);
    expect(foilCoefficients(Math.PI + 20 * DEG, keel, opt).attached).toBeLessThan(0.5);
    expect(foilCoefficients(20 * DEG, keel, opt).attached).toBeGreaterThan(0.9);
  });

  it('lift opposes drift, drag opposes motion', () => {
    // Moving forward and slipping to port: keel pushes to starboard and aft.
    const f = foilForce({ x: 2, y: 0.2 }, 0, keel, RHO_WATER, { crossFlow: false });
    expect(f.fy).toBeLessThan(0);
    expect(f.fx * 2 + f.fy * 0.2).toBeLessThan(0); // negative power: dissipative
    expect(foilForce({ x: 0, y: 0 }, 0, keel, RHO_WATER, { crossFlow: true })).toMatchObject({ fx: 0, fy: 0 });
  });
});
