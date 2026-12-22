import { describe, expect, it } from 'vitest';
import { boats } from '../../src/boats';
import { berthFits, checkFeasibility, handmadeMaps, validateMap } from '../../src/maps';

describe('handmade maps', () => {
  it('registers the v1 scenario set with unique ids', () => {
    const ids = handmadeMaps.map((m) => m.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toEqual(expect.arrayContaining([
      'open-water', 'river-pier-alongside', 'river-downstream', 'marina-finger-bows-in',
      'marina-finger-stern-in', 'marina-box-berth', 'fuel-dock', 'mooring-buoy',
    ]));
  });

  for (const map of handmadeMaps) {
    describe(map.id, () => {
      it('validates', () => {
        expect(validateMap(map).errors).toEqual([]);
      });

      if (map.targetBerthId && map.boatId) {
        const cfg = boats[map.boatId]!;
        const target = map.berths.find((b) => b.id === map.targetBerthId)!;
        it(`target berth fits the ${map.boatId}`, () => {
          expect(cfg).toBeDefined();
          expect(berthFits(map, target, cfg.loa, cfg.beam)).toBe(true);
        });
        it('is reachable with a 0.6·LOA clearance disk', () => {
          const r = checkFeasibility(map, { loa: cfg.loa });
          expect(r.reason).toBeUndefined();
          expect(r.ok).toBe(true);
        });
      }
    });
  }
});
