// Map catalogue. Owner: maps stream.
// TODO(maps): PLAN.md §5 — handmade scenarios (river pier, marina finger berth,
// box berth, fuel dock, buoy) and schema validation.
import type { MapData } from '../core/types';
import { openWater } from './handmade/openWater';

export const handmadeMaps: MapData[] = [openWater];
export { openWater };
