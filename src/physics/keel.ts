// Keel as a low-aspect-ratio foil. Owner: physics-core stream.
// TODO(physics-core): PLAN.md §3.3 — Helmbold lift slope, stall + blend into
// cross-flow regime, induced drag. Shares foil math with rudder (put it in foil.ts).

import type { PhysicsModel } from '../core/types';

export function keelModel(): PhysicsModel {
  return { id: 'keel', forces: () => [] };
}
