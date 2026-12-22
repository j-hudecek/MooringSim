// Seeded procedural map generator (PLAN.md §5.3). Owner: maps stream.
// Pipeline per attempt: layout grammar → occupancy + target berth → environment →
// random quarter-turn/mirror → approach point → validation → A* feasibility.
// Every random choice comes from an Rng forked from the seed, so a seed reproduces a map.
import { clamp } from '../../core/math';
import { createRng } from '../../core/rng';
import type { MapData } from '../../core/types';
import { buildClearanceGrid, cellSizeFor, checkFeasibility, findClearPoint } from '../feasibility';
import { beamForLoa, centroid } from '../geometry';
import { validateMap } from '../schema';
import { buildHarbourWall, buildRiverPier } from './alongside';
import { normAngle, transformDir, transformMap } from './common';
import type { Built, Ctx } from './common';
import { buildMarina } from './marina';
import { buildBuoyField, buildFuelDock } from './openLayouts';

export type MapType = 'riverPier' | 'marina' | 'harbourWall' | 'fuelDock' | 'buoyField';

export const MAP_TYPES: MapType[] = ['marina', 'riverPier', 'harbourWall', 'fuelDock', 'buoyField'];

export interface GeneratorOptions {
  seed: number;
  type: MapType;
  /** Player boat LOA, m — sizes berths and fairways. */
  boatLoa: number;
  difficulty: 1 | 2 | 3 | 4 | 5;
  /** Player boat beam, m (default: typical beam for the LOA). */
  boatBeam?: number;
}

const BUILDERS: Record<MapType, (c: Ctx) => Built> = {
  marina: buildMarina,
  riverPier: buildRiverPier,
  harbourWall: buildHarbourWall,
  fuelDock: buildFuelDock,
  buoyField: buildBuoyField,
};

const TYPE_NAMES: Record<MapType, string> = {
  marina: 'Marina finger berth',
  riverPier: 'River pier',
  harbourWall: 'Harbour wall',
  fuelDock: 'Fuel dock',
  buoyField: 'Mooring buoy field',
};

export const MAX_ATTEMPTS = 40;

/** Clearance disk radius used by the feasibility check, as a fraction of LOA. */
export const CLEARANCE_FACTOR = 0.6;

/** One attempt; returns the map or the reason it was rejected. */
export function generateAttempt(opts: GeneratorOptions, attempt: number): { map?: MapData; reason?: string } {
  const L = opts.boatLoa;
  const difficulty = clamp(Math.round(opts.difficulty), 1, 5);
  const rng = createRng(opts.seed).fork(`${opts.type}#${attempt}`);
  const c: Ctx = { rng, L, B: opts.boatBeam ?? beamForLoa(L), difficulty, t: (difficulty - 1) / 4 };
  const built = BUILDERS[opts.type](c);
  const tr = { quarterTurns: Math.floor(rng.next() * 4), mirror: rng.next() < 0.5 };
  const map = transformMap(built.map, tr);
  map.id = `gen-${opts.type}-${opts.seed}-d${difficulty}-${L.toFixed(1)}m`;
  map.name = `${TYPE_NAMES[opts.type]} #${opts.seed}`;
  map.seed = opts.seed;
  map.timeLimit = 900;
  map.description = `Generated ${TYPE_NAMES[opts.type].toLowerCase()}, difficulty ${difficulty}/5, for a ${L.toFixed(1)} m boat.`;
  map.wind.fromDirection = normAngle(map.wind.fromDirection);
  map.start.heading = normAngle(map.start.heading);
  for (const b of map.berths) b.heading = normAngle(b.heading);

  const target = map.berths.find((b) => b.id === map.targetBerthId);
  if (!target) return { reason: 'layout produced no target berth' };
  const radius = CLEARANCE_FACTOR * L;
  const grid = buildClearanceGrid(map, cellSizeFor(L));
  if (!target.approach) {
    const pos = findClearPoint(grid, centroid(target.zone), transformDir(built.approachDir, tr), radius + grid.cell, 4 * L + 40);
    if (!pos) return { reason: 'no clear water in front of the target berth' };
    target.approach = { pos, heading: target.heading };
  } else {
    target.approach.heading = normAngle(target.approach.heading);
  }

  const v = validateMap(map);
  if (!v.ok) return { reason: `validation: ${v.errors.slice(0, 3).join('; ')}` };
  const f = checkFeasibility(map, { loa: L, clearanceFactor: CLEARANCE_FACTOR, grid });
  if (!f.ok) return { reason: `feasibility: ${f.reason}` };
  return { map };
}

/**
 * Generate a map for `type`, sized for a boat of `boatLoa`. Deterministic per
 * (seed, type, boatLoa, difficulty). Rejected layouts are resampled.
 */
export function generateMap(opts: GeneratorOptions): MapData {
  const reasons: string[] = [];
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const r = generateAttempt(opts, attempt);
    if (r.map) return r.map;
    reasons.push(r.reason ?? 'unknown');
  }
  throw new Error(`generateMap(${opts.type}, seed ${opts.seed}): no feasible layout in ${MAX_ATTEMPTS} attempts:\n  ${reasons.join('\n  ')}`);
}
