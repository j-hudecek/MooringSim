import { describe, expect, it } from 'vitest';
import type { CurrentSpec } from '../../src/core/types';
import { createEnvironment, evalCurrent } from '../../src/environment';

const calmWind = { fromDirection: 0, speed: 0, gustiness: 0 };
const sp = (v: { x: number; y: number }) => Math.hypot(v.x, v.y);

describe('river current', () => {
  const river: CurrentSpec = { kind: 'river', centreline: [{ x: -500, y: 0 }, { x: 500, y: 0 }], halfWidth: 50, maxSpeed: 1.5 };

  it('peaks mid-channel and falls to ~0 at the banks', () => {
    expect(sp(evalCurrent(river, { x: 0, y: 0 }, 0))).toBeCloseTo(1.5, 9);
    let prev = Infinity;
    for (let y = 0; y <= 50; y += 5) {
      const s = sp(evalCurrent(river, { x: 30, y }, 0));
      expect(s).toBeLessThanOrEqual(prev);
      prev = s;
    }
    expect(sp(evalCurrent(river, { x: 0, y: 49 }, 0))).toBeLessThan(0.07);
    expect(sp(evalCurrent(river, { x: 0, y: -49 }, 0))).toBeLessThan(0.07);
    expect(sp(evalCurrent(river, { x: 0, y: 80 }, 0))).toBe(0);
  });

  it('flows along the centreline, first point to last, and continues past the ends', () => {
    const c = evalCurrent(river, { x: 100, y: 10 }, 0);
    expect(c.x).toBeGreaterThan(0);
    expect(c.y).toBeCloseTo(0, 12);
    expect(evalCurrent(river, { x: 700, y: 0 }, 0).x).toBeCloseTo(1.5, 9);
  });

  it('a larger profile exponent gives a flatter profile', () => {
    const flat: CurrentSpec = { ...river, profileExponent: 6 } as CurrentSpec;
    expect(sp(evalCurrent(flat, { x: 0, y: 35 }, 0))).toBeGreaterThan(sp(evalCurrent(river, { x: 0, y: 35 }, 0)));
  });

  it('turns smoothly around a bend', () => {
    const bend: CurrentSpec = { kind: 'river', centreline: [{ x: -300, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 300 }], halfWidth: 40, maxSpeed: 1 };
    // Walk along the inside of the bend; the flow direction must not jump.
    let prev: number | null = null;
    for (let s = -60; s <= 60; s += 1) {
      const p = s <= 0 ? { x: s - 5, y: 5 } : { x: -5, y: s + 5 };
      const c = evalCurrent(bend, p, 0);
      const a = Math.atan2(c.y, c.x);
      if (prev !== null) expect(Math.abs(a - prev)).toBeLessThan(0.1);
      prev = a;
    }
  });
});

describe('uniform and composite current', () => {
  it('tidal variation scales and can reverse the stream', () => {
    const tide: CurrentSpec = { kind: 'uniform', velocity: { x: 1, y: 0 }, tidalPeriod: 1000, tidalAmplitude: 1.5 };
    expect(evalCurrent(tide, { x: 0, y: 0 }, 0).x).toBeCloseTo(1, 9);
    expect(evalCurrent(tide, { x: 0, y: 0 }, 250).x).toBeCloseTo(2.5, 9);
    expect(evalCurrent(tide, { x: 0, y: 0 }, 750).x).toBeCloseTo(-0.5, 9);
  });

  it('composite sums its parts', () => {
    const c: CurrentSpec = {
      kind: 'composite',
      parts: [{ kind: 'uniform', velocity: { x: 0.2, y: 0 } }, { kind: 'uniform', velocity: { x: 0, y: -0.3 } }],
    };
    expect(evalCurrent(c, { x: 3, y: 4 }, 0)).toEqual({ x: 0.2, y: -0.3 });
  });
});

describe('obstruction wakes', () => {
  // A 40 m pier across a 1 m/s eastward stream, from x = 0 to 4.
  const pier = [{ x: 0, y: -20 }, { x: 4, y: -20 }, { x: 4, y: 20 }, { x: 0, y: 20 }];
  const map = (current: CurrentSpec) => ({ current, wind: calmWind, pontoons: [pier] });
  const stream: CurrentSpec = { kind: 'uniform', velocity: { x: 1, y: 0 } };

  it('leaves slack water and a back-eddy downstream, and recovers away from it', () => {
    const env = createEnvironment(map(stream));
    let minU = Infinity;
    for (let x = 6; x <= 60; x += 2) minU = Math.min(minU, env.currentAt({ x, y: 0 }, 0).x);
    expect(minU).toBeLessThan(0); // reversed flow in the recirculation bubble
    expect(env.currentAt({ x: 10, y: 0 }, 0).x).toBeLessThan(0.3);
    expect(env.currentAt({ x: -30, y: 0 }, 0)).toEqual({ x: 1, y: 0 }); // upstream untouched
    expect(env.currentAt({ x: 10, y: 60 }, 0).x).toBeCloseTo(1, 3); // outside the wake
    expect(env.currentAt({ x: 2000, y: 0 }, 0).x).toBeCloseTo(1, 3); // far downstream
    // Eddy cross-flow: just behind the face water spreads outward.
    expect(env.currentAt({ x: 8, y: 15 }, 0).y).toBeGreaterThan(0);
    expect(env.currentAt({ x: 8, y: -15 }, 0).y).toBeLessThan(0);
  });

  it('can be switched off', () => {
    const env = createEnvironment(map(stream), undefined, { obstructionWakes: false });
    expect(env.currentAt({ x: 10, y: 0 }, 0)).toEqual({ x: 1, y: 0 });
  });

  it('wakes follow the tide to the other side', () => {
    const tide: CurrentSpec = { kind: 'uniform', velocity: { x: 1, y: 0 }, tidalPeriod: 1000, tidalAmplitude: 2 };
    const env = createEnvironment(map(tide));
    // t = 750: stream is −1 m/s (westward) → wake on the west side.
    expect(env.currentAt({ x: -10, y: 0 }, 750).x).toBeGreaterThan(-0.3);
    expect(env.currentAt({ x: 14, y: 0 }, 750).x).toBeCloseTo(-1, 6);
    // t = 250: +3 m/s eastward → wake on the east side.
    expect(env.currentAt({ x: 14, y: 0 }, 250).x).toBeLessThan(1);
    expect(env.currentAt({ x: -10, y: 0 }, 250).x).toBeCloseTo(3, 6);
  });

  it('a pier jutting into a river picks up the stream at its head', () => {
    const river: CurrentSpec = { kind: 'river', centreline: [{ x: -500, y: 0 }, { x: 500, y: 0 }], halfWidth: 60, maxSpeed: 1 };
    // Pier from the north bank (y = 60) out to y = 20.
    const jetty = [{ x: 0, y: 20 }, { x: 4, y: 20 }, { x: 4, y: 60 }, { x: 0, y: 60 }];
    const env = createEnvironment({ current: river, wind: calmWind, quays: [jetty] });
    const behind = env.currentAt({ x: 12, y: 30 }, 0).x;
    const open = evalCurrent(river, { x: 12, y: 30 }, 0).x;
    expect(behind).toBeLessThan(0.5 * open);
    expect(env.currentAt({ x: 12, y: -30 }, 0).x).toBeCloseTo(evalCurrent(river, { x: 12, y: -30 }, 0).x, 3);
  });
});
