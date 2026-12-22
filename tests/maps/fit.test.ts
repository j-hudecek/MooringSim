import { describe, expect, it } from 'vitest';
import { boats } from '../../src/boats';
import { handmadeMaps, validateMap } from '../../src/maps';
import { fitMapToBoat, targetFits } from '../../src/maps/fit';
import { buildColliders, findContact } from '../../src/physics/contact';
import { bodyToWorld } from '../../src/core/math';

describe('fitMapToBoat', () => {
  for (const boat of Object.values(boats)) {
    for (const map of handmadeMaps) {
      it(`${boat.id} on ${map.id}: target berth fits and start is clear`, () => {
        const { map: fitted } = fitMapToBoat(map, { loa: boat.loa, beam: boat.beam }, 1234);
        expect(validateMap(fitted).ok).toBe(true);
        expect(targetFits(fitted, boat)).toBe(true);
        const hull = boat.outline.map((v) => {
          const w = bodyToWorld(v, fitted.start.heading);
          return { x: fitted.start.pos.x + w.x, y: fitted.start.pos.y + w.y };
        });
        for (const c of buildColliders(fitted)) expect(findContact(hull, c.poly)).toBeNull();
      });
    }
  }

  it('keeps the drawn map when the boat fits it', () => {
    const river = handmadeMaps.find((m) => m.id === 'river-pier-alongside')!;
    const r = fitMapToBoat(river, boats.yacht32!, 1);
    expect(r.map).toBe(river);
    expect(r.note).toBeNull();
  });

  it('does not send the 80 ft into the 32 ft river gap', () => {
    const river = handmadeMaps.find((m) => m.id === 'river-pier-alongside')!;
    const r = fitMapToBoat(river, boats.yacht80!, 1);
    expect(r.note).not.toBeNull();
    expect(targetFits(r.map, boats.yacht80!)).toBe(true);
  });
});
