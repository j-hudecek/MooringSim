import { describe, expect, it } from 'vitest';
import { boats } from '../../src/boats';
import { computeScore, hullSpeed } from '../../src/game/score';

const cfg = boats.yacht32!;
const base = { mode: 'lines' as const, distance: 150, cfg, touches: 0, bumps: 0, crewCommands: 4, idealCommands: 4 };

describe('score', () => {
  it('a quick, clean run with the fewest commands scores full marks', () => {
    const s = computeScore({ ...base, seconds: 60 });
    expect(s.total).toBe(s.max);
    expect(s.max).toBe(1000);
  });

  it('the reference run is the straight-line distance at hull speed', () => {
    const s = computeScore({ ...base, seconds: 60 });
    expect(s.referenceSeconds).toBeCloseTo(150 / hullSpeed(cfg.lwl), 6);
    expect(hullSpeed(cfg.lwl) / 0.5144).toBeGreaterThan(6);
  });

  it('slow runs, bumps, extra commands and parted lines all cost points', () => {
    const clean = computeScore({ ...base, seconds: 60 }).total;
    expect(computeScore({ ...base, seconds: 600 }).total).toBeLessThan(clean);
    expect(computeScore({ ...base, seconds: 60, bumps: 1 }).total).toBe(clean - 100);
    expect(computeScore({ ...base, seconds: 60, crewCommands: 8 }).total).toBe(clean - 150);
    expect(computeScore({ ...base, seconds: 60, partedLines: 1 }).total).toBe(clean - 75);
  });

  it('precision mode has no crew part', () => {
    const s = computeScore({ ...base, mode: 'precision', seconds: 60 });
    expect(s.parts.map((p) => p.label)).toEqual(['Time', 'Contacts']);
    expect(s.max).toBe(1000);
  });
});
