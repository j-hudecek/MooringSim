// Aerodynamic windage on hull, rig and furled sails. Owner: environment stream.
// TODO(environment): PLAN.md §3.7 — apparent wind (wind − boat ground velocity),
// angle-dependent C_X/C_Y/C_N tables, CE position varying with angle.

import type { PhysicsModel } from '../core/types';

export function windageModel(): PhysicsModel {
  return { id: 'windage', forces: () => [] };
}
