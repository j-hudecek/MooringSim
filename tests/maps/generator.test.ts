import { describe, expect, it } from 'vitest';
import { berthFits, checkFeasibility, generateMap, MAP_TYPES, validateMap } from '../../src/maps';
import type { MapType } from '../../src/maps';
import { beamForLoa, centroid } from '../../src/maps/geometry';

const LOAS = [9.8, 15.8, 24.4];
const opts = (type: MapType, seed: number) => ({
  seed,
  type,
  boatLoa: LOAS[seed % LOAS.length]!,
  difficulty: (1 + (seed % 5)) as 1 | 2 | 3 | 4 | 5,
});

describe('generateMap', () => {
  it('is deterministic per seed', () => {
    for (const type of MAP_TYPES) {
      for (const seed of [1, 42, 9001]) {
        expect(generateMap(opts(type, seed))).toEqual(generateMap(opts(type, seed)));
      }
    }
  });

  it('gives different maps for different seeds', () => {
    for (const type of MAP_TYPES) {
      const a = JSON.stringify(generateMap({ ...opts(type, 3), seed: 3 }));
      const b = JSON.stringify(generateMap({ ...opts(type, 3), seed: 4 }));
      expect(a).not.toEqual(b);
    }
  });

  it('keeps river current along the channel and fuel-dock wind offshore', () => {
    for (let seed = 0; seed < 20; seed++) {
      const river = generateMap(opts('riverPier', seed));
      expect(river.current.kind).toBe('river');
      const fuel = generateMap(opts('fuelDock', seed));
      // Offshore: the wind comes from the shore side, i.e. roughly opposite the start→dock direction.
      const target = fuel.berths.find((b) => b.id === fuel.targetBerthId)!;
      const c = centroid(target.zone);
      const toShore = Math.atan2(c.y - fuel.start.pos.y, c.x - fuel.start.pos.x);
      const diff = Math.abs(((fuel.wind.fromDirection - toShore + 3 * Math.PI) % (2 * Math.PI)) - Math.PI);
      expect(diff).toBeLessThan((60 * Math.PI) / 180);
    }
  });

  for (const type of MAP_TYPES) {
    it(`${type}: 200 seeds all validate, fit the boat and pass the A* feasibility check`, () => {
      for (let seed = 0; seed < 200; seed++) {
        const o = opts(type, seed);
        const map = generateMap(o);
        const v = validateMap(map);
        if (!v.ok) throw new Error(`${type} seed ${seed}: ${v.errors.join('; ')}`);
        const target = map.berths.find((b) => b.id === map.targetBerthId);
        expect(target, `${type} seed ${seed}: target`).toBeDefined();
        expect(target!.occupied).toBe(false);
        const beam = beamForLoa(o.boatLoa);
        expect(target!.length!).toBeGreaterThanOrEqual(o.boatLoa);
        expect(target!.width!).toBeGreaterThanOrEqual(beam);
        expect(berthFits(map, target!, o.boatLoa, beam), `${type} seed ${seed}: fit`).toBe(true);
        const f = checkFeasibility(map, { loa: o.boatLoa, clearanceFactor: 0.6 });
        expect(f.ok, `${type} seed ${seed}: ${f.reason}`).toBe(true);
      }
    }, 60_000);
  }

  it('uses tighter berths at higher difficulty', () => {
    const spare = (d: 1 | 5): number => {
      let sum = 0;
      for (let seed = 0; seed < 30; seed++) {
        const m = generateMap({ seed, type: 'marina', boatLoa: 9.8, difficulty: d });
        sum += m.berths.find((b) => b.id === m.targetBerthId)!.length! - 9.8;
      }
      return sum / 30;
    };
    expect(spare(5)).toBeLessThan(spare(1));
  });
});
