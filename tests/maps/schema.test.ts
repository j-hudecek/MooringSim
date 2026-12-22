import { describe, expect, it } from 'vitest';
import { vec } from '../../src/core/math';
import type { MapData } from '../../src/core/types';
import { riverPierAlongside, validateMap } from '../../src/maps';
import { rect } from '../../src/maps/geometry';

const clone = (m: MapData): MapData => structuredClone(m);
const errorsOf = (m: MapData): string => validateMap(m).errors.join('\n');

describe('validateMap', () => {
  it('accepts a valid map', () => {
    expect(validateMap(riverPierAlongside)).toEqual({ ok: true, errors: [] });
  });

  it('rejects degenerate and self-intersecting polygons', () => {
    const m = clone(riverPierAlongside);
    m.pontoons.push([vec(0, 0), vec(10, 0), vec(20, 0)]);
    m.pontoons.push([vec(0, 0), vec(10, 10), vec(10, 0), vec(0, 4)]);
    m.pontoons.push([vec(0, 0), vec(1, 1)]);
    const e = errorsOf(m);
    expect(e).toMatch(/degenerate/);
    expect(e).toMatch(/self-intersecting/);
    expect(e).toMatch(/at least 3 vertices/);
  });

  it('rejects bad bounds and structures outside them', () => {
    const m = clone(riverPierAlongside);
    m.quays.push(rect(240, 0, 270, 5));
    expect(errorsOf(m)).toMatch(/quays\[1\]: outside bounds/);
    m.bounds = { min: vec(0, 0), max: vec(0, 10) };
    expect(errorsOf(m)).toMatch(/bounds/);
  });

  it('allows land to run past the bounds', () => {
    // Both river banks already extend beyond the map edge.
    expect(riverPierAlongside.land.some((p) => p.some((q) => q.x < riverPierAlongside.bounds.min.x))).toBe(true);
    expect(validateMap(riverPierAlongside).ok).toBe(true);
  });

  it('rejects a berth overlapping land, a structure, a pile or a moored boat', () => {
    const m = clone(riverPierAlongside);
    m.berths.push({ id: 'on-land', zone: rect(0, 40, 10, 50), heading: 0, headingTolerance: 0.2, occupied: false });
    m.piles.push({ pos: vec(-25, 42), radius: 0.3 }); // inside the target gap
    const e = errorsOf(m);
    expect(e).toMatch(/'on-land': zone overlaps land/);
    expect(e).toMatch(/'on-land': zone overlaps quays/);
    expect(e).toMatch(/'quay-gap': zone overlaps piles/);
    const m2 = clone(riverPierAlongside);
    m2.mooredBoats[0]!.pos = vec(-25.5, 42);
    expect(errorsOf(m2)).toMatch(/free berth overlaps mooredBoats\[0\]/);
  });

  it('rejects a start inside land, a structure or a boat', () => {
    const m = clone(riverPierAlongside);
    m.start.pos = vec(0, 60);
    expect(errorsOf(m)).toMatch(/start: inside land/);
    m.start.pos = riverPierAlongside.mooredBoats[1]!.pos;
    expect(errorsOf(m)).toMatch(/start: inside mooredBoats\[1\]/);
    m.start.pos = vec(-30, -40);
    m.piles.push({ pos: vec(-30, -40), radius: 0.5 });
    expect(errorsOf(m)).toMatch(/start: inside piles/);
  });

  it('rejects missing or occupied target berths and duplicate ids', () => {
    const m = clone(riverPierAlongside);
    m.targetBerthId = 'nope';
    expect(errorsOf(m)).toMatch(/targetBerthId 'nope' does not exist/);
    m.targetBerthId = 'quay-gap';
    m.berths[0]!.occupied = true;
    expect(errorsOf(m)).toMatch(/is occupied/);
    m.berths.push({ ...m.berths[0]! });
    expect(errorsOf(m)).toMatch(/duplicate id/);
  });

  it('rejects overlapping moored boats and invalid environment specs', () => {
    const m = clone(riverPierAlongside);
    m.mooredBoats.push({ ...m.mooredBoats[0]! });
    m.current = { kind: 'river', centreline: [vec(0, 0)], halfWidth: 0, maxSpeed: 1 };
    m.wind.gustiness = 2;
    const e = errorsOf(m);
    expect(e).toMatch(/overlaps mooredBoats\[0\]/);
    expect(e).toMatch(/centreline/);
    expect(e).toMatch(/halfWidth/);
    expect(e).toMatch(/gustiness/);
  });
});
