// Open-water drill area with one pontoon for reference. Owner: maps stream.
import { DEG, KNOT } from '../../core/math';
import type { MapData } from '../../core/types';

export const openWater: MapData = {
  id: 'open-water',
  name: 'Open water drills',
  bounds: { min: { x: -200, y: -200 }, max: { x: 200, y: 200 } },
  land: [],
  quays: [],
  pontoons: [[{ x: 40, y: -2 }, { x: 80, y: -2 }, { x: 80, y: 2 }, { x: 40, y: 2 }]],
  piles: [],
  bollards: [{ x: 45, y: 2 }, { x: 60, y: 2 }, { x: 75, y: 2 }],
  berths: [],
  mooredBoats: [],
  current: { kind: 'uniform', velocity: { x: 0, y: 0 } },
  wind: { fromDirection: 90 * DEG, speed: 8 * KNOT, gustiness: 0.2 },
  start: { pos: { x: 0, y: 0 }, heading: 0, speed: 0 },
};
