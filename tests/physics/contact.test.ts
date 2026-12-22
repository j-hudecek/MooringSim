import { describe, expect, it } from 'vitest';
import { boats } from '../../src/boats';
import { KNOT } from '../../src/core/math';
import type { MapData } from '../../src/core/types';
import { calmEnvironment } from '../../src/environment';
import { createContactState, crashLimit } from '../../src/physics/contact';
import { createWorld, initialBoatState, stepWorld } from '../../src/physics/world';
import { openWater } from '../../src/maps';

// A quay face at x = 20 running north–south, or a moored boat lying across the path.
const quayMap: MapData = { ...openWater, quays: [[{ x: 20, y: -50 }, { x: 30, y: -50 }, { x: 30, y: 50 }, { x: 20, y: 50 }]], pontoons: [], mooredBoats: [] };
const boatMap: MapData = {
  ...openWater,
  pontoons: [],
  quays: [],
  mooredBoats: [{ hull: 'generic', scale: 1, pos: { x: 22, y: 0 }, heading: Math.PI / 2, loa: 10, beam: 3.4 }],
};

/** Coast at `speedKn` straight at the obstacle (engine in neutral) and return the world after 20 s. */
function ram(map: MapData, boatId: string, speedKn: number, fendersOut = false) {
  const cfg = boats[boatId]!;
  const w = createWorld(cfg, calmEnvironment(), initialBoatState({ x: 20 - cfg.loa / 2 - 1, y: 0 }, 0, speedKn * KNOT), undefined, createContactState(map));
  w.contacts.fendersOut = fendersOut;
  for (let i = 0; i < 120 * 20 && !w.contacts.crash; i++) stepWorld(w);
  return w;
}

describe('collisions', () => {
  it('a gentle touch on the quay is not a crash and the boat does not pass through', () => {
    const w = ram(quayMap, 'yacht32', 0.3);
    expect(w.contacts.events.length).toBeGreaterThan(0);
    expect(w.contacts.crash).toBeNull();
    expect(w.boat.pos.x + boats.yacht32!.loa / 2).toBeLessThan(20.1);
  });

  it('hitting the quay hard ends the run', () => {
    const w = ram(quayMap, 'yacht32', 3);
    expect(w.contacts.crash?.kind).toBe('quay');
  });

  it('moored boats are less forgiving than the quay', () => {
    const m = boats.yacht32!.mass;
    expect(crashLimit('boat', false, m)).toBeLessThan(crashLimit('quay', false, m));
    const w = ram(boatMap, 'yacht32', 1.3);
    expect(w.contacts.crash?.kind).toBe('boat');
    expect(ram(quayMap, 'yacht32', 1.3).contacts.crash).toBeNull();
  });

  it('heavier boats have lower crash limits', () => {
    expect(crashLimit('quay', false, boats.yacht80!.mass)).toBeLessThan(crashLimit('quay', false, boats.yacht32!.mass));
  });

  it('fenders raise the limit for a beam-on contact', () => {
    // Drift sideways onto the quay so a starboard fender takes the contact.
    const cfg = boats.yacht32!;
    const run = (fendersOut: boolean) => {
      const s = initialBoatState({ x: 20 - cfg.beam / 2 - 0.3, y: 0 }, Math.PI / 2, 0);
      // Heading north, the quay (east) is on the starboard side: v < 0 moves to starboard.
      s.v = -1.8 * KNOT;
      const w = createWorld(cfg, calmEnvironment(), s, undefined, createContactState(quayMap));
      w.contacts.fendersOut = fendersOut;
      for (let i = 0; i < 120 * 5 && !w.contacts.crash; i++) stepWorld(w);
      return w.contacts;
    };
    expect(run(false).crash).not.toBeNull();
    const fendered = run(true);
    expect(fendered.crash).toBeNull();
    expect(fendered.events[0]?.fendered).toBe(true);
  });
});
