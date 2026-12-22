// Map catalogue. Owner: maps stream.
import type { MapData } from '../core/types';
import { fuelDock, mooringBuoy } from './handmade/harbour';
import { marinaBoxBerth, marinaFingerBowsIn, marinaFingerSternIn } from './handmade/marina';
import { openWater } from './handmade/openWater';
import { riverDownstream, riverPierAlongside } from './handmade/river';

/** Handmade scenario set, PLAN.md §5.2 (in teaching order). */
export const handmadeMaps: MapData[] = [
  openWater,
  riverPierAlongside,
  riverDownstream,
  marinaFingerBowsIn,
  marinaFingerSternIn,
  marinaBoxBerth,
  fuelDock,
  mooringBuoy,
];

export const mapsById: Record<string, MapData> = Object.fromEntries(handmadeMaps.map((m) => [m.id, m]));

export { openWater, riverPierAlongside, riverDownstream, marinaFingerBowsIn, marinaFingerSternIn, marinaBoxBerth, fuelDock, mooringBuoy };
export { validateMap, assertValidMap, berthFits } from './schema';
export type { ValidationResult } from './schema';
export { checkFeasibility, buildClearanceGrid, findPath } from './feasibility';
export type { FeasibilityResult } from './feasibility';
export { generateMap, MAP_TYPES } from './generator';
export type { GeneratorOptions, MapType } from './generator';
