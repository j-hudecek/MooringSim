// 32 ft cruising sloop. Values from PLAN.md §4 — tune against §8.
import { DEG } from '../core/math';
import type { BoatConfig } from '../core/types';
import { yachtOutline, yachtStrips } from './geometry';

const loa = 9.8, lwl = 8.5, beam = 3.3, mass = 4500;

export const yacht32: BoatConfig = {
  id: 'yacht32',
  name: '32 ft sloop',
  loa, lwl, beam, mass,
  inertiaZ: mass * (0.25 * loa) ** 2,
  addedMass: { surge: 0.08, sway: 0.8, yaw: 0.45 },
  maxDraft: 1.8,
  outline: yachtOutline(loa, beam),
  strips: yachtStrips(lwl, 0.55, { x: 0.3, chord: 1.2, draft: 1.8 }, { x: -3.5, chord: 0.45, draft: 1.5 }),
  hydro: { crossFlowCd: 1.0, formFactor: 1.25, waveCoeff: 5, asternFactor: 1.3 },
  keel: { x: 0.3, area: 1.6, aspectRatio: 1.2, stallAngle: 20 * DEG },
  rudder: { x: -3.5, area: 0.55, aspectRatio: 2.4, stallAngle: 25 * DEG, endPlateFactor: 1.5, maxAngle: 35 * DEG, rate: 25 * DEG, washFraction: 0.35, reverseEffectiveness: 0.55 },
  engine: { maxRps: 2800 / 60 / 2.2, idleRps: 850 / 60 / 2.2, rpmTau: 0.5, gearDelay: 0.5 },
  propeller: { x: -1.6, diameter: 0.38, handedness: 'right', drive: 'saildrive', kt0: 0.204, asternEfficiency: 0.6, walkAhead: 0.02, walkAstern: 0.06, walkFadeSpeed: 0.6, wakeFraction: 0.08, ktZeroJ: 0.8 },
  windage: { sideArea: 19, frontArea: 6, ceX: 0.8 },
  cleats: [
    { id: 'bowP', pos: { x: 4.6, y: 0.4 } }, { id: 'bowS', pos: { x: 4.6, y: -0.4 } },
    { id: 'midP', pos: { x: 0, y: 1.55 } }, { id: 'midS', pos: { x: 0, y: -1.55 } },
    { id: 'sternP', pos: { x: -4.7, y: 1.1 } }, { id: 'sternS', pos: { x: -4.7, y: -1.1 } },
  ],
  fenders: [{ x: 2.5, y: 1.5 }, { x: 0, y: 1.65 }, { x: -2.5, y: 1.5 }, { x: 2.5, y: -1.5 }, { x: 0, y: -1.65 }, { x: -2.5, y: -1.5 }],
  crew: 2,
  lineStiffness: 1.2e5,
  lineBreakingLoad: 30e3,
};
