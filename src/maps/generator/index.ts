// Seeded procedural map generator. Owner: maps stream.
// TODO(maps): PLAN.md §5.3 — layout grammar per type, occupancy, target berth,
// environment consistent with geography, A* feasibility check.
import type { MapData } from '../../core/types';

export type MapType = 'riverPier' | 'marina' | 'harbourWall' | 'fuelDock' | 'buoyField';

export interface GeneratorOptions {
  seed: number;
  type: MapType;
  /** Player boat LOA, m — sizes berths and fairways. */
  boatLoa: number;
  difficulty: 1 | 2 | 3 | 4 | 5;
}

export function generateMap(_opts: GeneratorOptions): MapData {
  throw new Error('generateMap: not implemented yet (maps stream)');
}
