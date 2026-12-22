// Registry of physics models, in update order. All stubs are pre-registered so
// workstreams edit only their own module files, never this list.
// Order matters for update(): actuators that write Actuators fields
// (propulsion → propWashSpeed) run before models that read them (rudder).

import type { PhysicsModel } from '../core/types';
import { hullModel } from './hull';
import { keelModel } from './keel';
import { propulsionModel } from './propulsion';
import { rudderModel } from './rudder';
import { thrustersModel } from './thrusters';
import { windageModel } from './windage';

export const defaultModels = (): PhysicsModel[] => [
  propulsionModel(),
  thrustersModel(),
  rudderModel(),
  hullModel(),
  keelModel(),
  windageModel(),
];
