// Make sure the scenario suits the chosen boat. Handmade maps are drawn for one
// boat size; for another boat, retarget to a free berth that fits, or fall back
// to a generated map of the same kind sized for the boat.

import type { Berth, MapData } from '../core/types';
import { centroid } from './geometry';
import type { MapType } from './generator';
import { generateMap } from './generator';
import { berthFits, obstacleAt } from './schema';

/** Generator type that matches each handmade scenario. */
const HANDMADE_TYPE: Record<string, MapType> = {
  'river-pier-alongside': 'riverPier',
  'river-downstream': 'riverPier',
  'marina-finger-bows-in': 'marina',
  'marina-finger-stern-in': 'marina',
  'marina-box-berth': 'marina',
  'fuel-dock': 'fuelDock',
  'mooring-buoy': 'buoyField',
};

export interface BoatSize {
  loa: number;
  beam: number;
}

export interface FittedMap {
  map: MapData;
  /** What was changed, for the player; null if the map was used as drawn. */
  note: string | null;
}

/** Hull positions along the boat's centreline at the start pose, checked for overlap. */
function startIsClear(map: MapData, boat: BoatSize): boolean {
  const { pos, heading } = map.start;
  const c = Math.cos(heading), s = Math.sin(heading);
  for (let i = -4; i <= 4; i++) {
    const along = (i / 8) * boat.loa;
    for (const side of [-0.5, 0, 0.5]) {
      const across = side * boat.beam;
      const p = { x: pos.x + along * c - across * s, y: pos.y + along * s + across * c };
      if (obstacleAt(map, p)) return false;
    }
  }
  return true;
}

export function targetFits(map: MapData, boat: BoatSize): boolean {
  const target = map.berths.find((b) => b.id === map.targetBerthId);
  return !target || berthFits(map, target, boat.loa, boat.beam);
}

/** Return a map the boat can actually use. Deterministic for a given seed. */
export function fitMapToBoat(map: MapData, boat: BoatSize, seed: number): FittedMap {
  const target = map.berths.find((b) => b.id === map.targetBerthId);
  if (!target) return { map, note: null };
  if (berthFits(map, target, boat.loa, boat.beam) && startIsClear(map, boat)) return { map, note: null };

  // Another free berth of the same kind that fits, nearest to the original target.
  const t0 = centroid(target.zone);
  const candidates = map.berths
    .filter((b): b is Berth => !b.occupied && b.id !== target.id && (b.kind ?? null) === (target.kind ?? null))
    .filter((b) => berthFits(map, b, boat.loa, boat.beam))
    .sort((a, b) => dist(centroid(a.zone), t0) - dist(centroid(b.zone), t0));
  const alt = candidates[0];
  if (alt && startIsClear(map, boat)) {
    return {
      map: { ...map, targetBerthId: alt.id },
      note: `Berth ${target.id} is too small for this boat: your berth is ${alt.id}.`,
    };
  }

  const type = HANDMADE_TYPE[map.id];
  if (!type) return { map, note: null };
  const generated = generateMap({ seed, type, boatLoa: boat.loa, boatBeam: boat.beam, difficulty: 3 });
  return {
    map: generated,
    note: `"${map.name}" is laid out for a smaller boat, so this is a generated ${generated.name.replace(/ #\d+$/, '').toLowerCase()} sized for yours.`,
  };
}

const dist = (a: { x: number; y: number }, b: { x: number; y: number }): number => Math.hypot(a.x - b.x, a.y - b.y);
