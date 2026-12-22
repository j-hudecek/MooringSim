import { describe, expect, it } from 'vitest';
import { DEG, KNOT, type Vec2 } from '../../src/core/math';
import { createRng } from '../../src/core/rng';
import type { WindSpec } from '../../src/core/types';
import { createEnvironment, MAX_DIRECTION_DEVIATION, WindField } from '../../src/environment';

const still = { kind: 'uniform', velocity: { x: 0, y: 0 } } as const;
const spec = (over: Partial<WindSpec> = {}): WindSpec => ({ fromDirection: 90 * DEG, speed: 15 * KNOT, gustiness: 0.5, ...over });
const angleBetween = (a: Vec2, b: Vec2) => Math.atan2(a.x * b.y - a.y * b.x, a.x * b.x + a.y * b.y);

describe('wind field', () => {
  it('is deterministic for a seed and independent of query order', () => {
    const pts = [0, 37, 250].flatMap((x) => [-80, 0, 120].map((y) => ({ x, y })));
    const times = [0, 3.3, 61, 600, 1799.9];
    const sample = (seed: number, reverse: boolean) => {
      const env = createEnvironment({ current: still, wind: spec() }, createRng(seed));
      const ts = reverse ? [...times].reverse() : times;
      const out = new Map<string, Vec2>();
      for (const t of ts) for (const p of pts) out.set(`${t}|${p.x}|${p.y}`, env.windAt(p, t));
      return [...out.entries()].sort(([a], [b]) => a.localeCompare(b));
    };
    expect(sample(42, false)).toEqual(sample(42, true));
    expect(sample(42, false)).not.toEqual(sample(43, false));
  });

  it('never deviates more than ~15° from the mean direction and never reverses (3 h, very gusty)', () => {
    for (const seed of [1, 2, 3]) {
      const env = createEnvironment({ current: still, wind: spec({ gustiness: 1 }) }, createRng(seed));
      const mean = { x: 0, y: -1 }; // from the north → blows south
      let maxDev = 0;
      for (let t = 0; t < 3 * 3600; t += 2) {
        const p = { x: (t * 7) % 400 - 200, y: (t * 3) % 300 - 150 };
        const w = env.windAt(p, t);
        maxDev = Math.max(maxDev, Math.abs(angleBetween(mean, w)));
        expect(w.x * mean.x + w.y * mean.y).toBeGreaterThan(0);
      }
      expect(maxDev).toBeLessThanOrEqual(15 * DEG);
      expect(maxDev).toBeLessThanOrEqual(MAX_DIRECTION_DEVIATION + 1e-9);
      expect(maxDev).toBeGreaterThan(3 * DEG); // it does shift
    }
  });

  it('gusts vary speed by roughly ±30 % at gustiness 0.5', () => {
    const env = createEnvironment({ current: still, wind: spec() }, createRng(7));
    const p = { x: 0, y: 0 };
    let lo = Infinity, hi = -Infinity;
    for (let t = 0; t < 3600; t += 1) {
      const w = env.windAt(p, t);
      const s = Math.hypot(w.x, w.y) / (15 * KNOT);
      lo = Math.min(lo, s);
      hi = Math.max(hi, s);
    }
    expect(hi).toBeGreaterThan(1.15);
    expect(hi).toBeLessThan(1.6);
    expect(lo).toBeLessThan(0.9);
    expect(lo).toBeGreaterThan(0.4);
  });

  it('is steady with zero gustiness and zero with zero speed', () => {
    const env = createEnvironment({ current: still, wind: spec({ gustiness: 0 }) }, createRng(1));
    const w0 = env.windAt({ x: 0, y: 0 }, 0);
    expect(Math.hypot(w0.x, w0.y)).toBeCloseTo(15 * KNOT, 6);
    expect(env.gustPatches!(100)).toEqual([]);
    const calm = createEnvironment({ current: still, wind: spec({ speed: 0 }) });
    expect(calm.windAt({ x: 5, y: 5 }, 10)).toEqual({ x: 0, y: 0 });
  });

  it('exposes gust patches that travel downwind and match the sampled field', () => {
    // Freeze the field-wide OU parts so the speed factor comes from patches only.
    const field = new WindField(spec(), createRng(3), { speedSigma: 0, directionSigma: 0 });
    const region = { min: { x: -300, y: -300 }, max: { x: 300, y: 300 } };
    const patches = field.gustPatches(200, region);
    expect(patches.length).toBeGreaterThan(3);
    for (const g of patches) {
      expect(g.velocity.x).toBeCloseTo(0, 9);
      expect(g.velocity.y).toBeLessThan(0); // wind from the north drifts patches south
      expect(g.radiusAlong).toBeGreaterThan(g.radiusCross * 0.5);
    }
    const strong = patches.filter((g) => Math.abs(g.strength) > 0.15);
    expect(strong.length).toBeGreaterThan(0);
    for (const g of strong) {
      const f = field.speedFactor(g.pos, 200) - 1;
      expect(Math.sign(f)).toBe(Math.sign(g.strength));
    }
    // A patch is found again 5 s later, displaced by velocity · 5.
    const g = strong[0]!;
    const later = field.gustPatches(205, region);
    const moved = later.find((q) => Math.hypot(q.pos.x - (g.pos.x + g.velocity.x * 5), q.pos.y - (g.pos.y + g.velocity.y * 5)) < 1e-6);
    expect(moved).toBeDefined();
  });

  it('shelters downwind of a building, recovering far away and outside the shadow', () => {
    // Wind from the north; a 20 m wide shed centred at (0, 20).
    const shed = [{ x: -10, y: 15 }, { x: 10, y: 15 }, { x: 10, y: 25 }, { x: -10, y: 25 }];
    const env = createEnvironment({ current: still, wind: spec({ gustiness: 0, shelters: [shed] }) }, createRng(1));
    const speed = (x: number, y: number) => Math.hypot(env.windAt({ x, y }, 0).x, env.windAt({ x, y }, 0).y) / (15 * KNOT);
    expect(speed(0, 10)).toBeLessThan(0.4); // right behind the wall
    expect(speed(0, -40)).toBeGreaterThan(speed(0, 10)); // recovering
    expect(speed(0, -400)).toBeGreaterThan(0.95); // far downwind
    expect(speed(40, 10)).toBeCloseTo(1, 6); // beside the shadow
    expect(speed(0, 60)).toBeCloseTo(1, 6); // upwind
  });
});
