// 52 ft performance cruiser with bow thruster. Values from PLAN.md §4.
import { DEG } from '../core/math';
import type { BoatConfig } from '../core/types';
import { yachtOutline, yachtStrips } from './geometry';

const loa = 15.8, lwl = 14, beam = 4.7, mass = 18000;

export const yacht52: BoatConfig = {
  id: 'yacht52',
  name: '52 ft cruiser',
  loa, lwl, beam, mass,
  inertiaZ: mass * (0.25 * loa) ** 2,
  addedMass: { surge: 0.07, sway: 0.8, yaw: 0.45 },
  maxDraft: 2.4,
  outline: yachtOutline(loa, beam),
  strips: yachtStrips(lwl, 0.8, { x: 0.5, chord: 2.0, draft: 2.4 }, { x: -5.8, chord: 0.7, draft: 2.0 }),
  hydro: { crossFlowCd: 1.0, formFactor: 1.25, waveCoeff: 5, asternFactor: 1.3 },
  keel: { x: 0.5, area: 3.8, aspectRatio: 1.3, stallAngle: 20 * DEG },
  rudder: { x: -5.8, area: 1.2, aspectRatio: 2.5, stallAngle: 25 * DEG, endPlateFactor: 1.5, maxAngle: 35 * DEG, rate: 10 * DEG, washFraction: 0.4, reverseEffectiveness: 0.5 },
  engine: { maxRps: 3000 / 60 / 2.5, idleRps: 800 / 60 / 2.5, rpmTau: 0.8, gearDelay: 0.8 },
  propeller: { x: -3.2, diameter: 0.55, handedness: 'right', drive: 'shaft', kt0: 0.222, asternEfficiency: 0.6, walkAhead: 0.03, walkAstern: 0.09, walkFadeSpeed: 0.7, wakeFraction: 0.15, ktZeroJ: 0.7 },
  bowThruster: { x: 7.0, maxThrust: 2500, proportional: false, spoolTau: 0.3, maxContinuous: 150, fadeSpeed: 2.0 },
  windage: { sideArea: 42, frontArea: 12, ceX: 1.4 },
  cleats: [
    { id: 'bowP', pos: { x: 7.5, y: 0.5 } }, { id: 'bowS', pos: { x: 7.5, y: -0.5 } },
    { id: 'midP', pos: { x: 0, y: 2.2 } }, { id: 'midS', pos: { x: 0, y: -2.2 } },
    { id: 'sternP', pos: { x: -7.6, y: 1.6 } }, { id: 'sternS', pos: { x: -7.6, y: -1.6 } },
  ],
  fenders: [{ x: 4, y: 2.1 }, { x: 1.3, y: 2.3 }, { x: -1.3, y: 2.3 }, { x: -4, y: 2.1 }, { x: 4, y: -2.1 }, { x: 1.3, y: -2.3 }, { x: -1.3, y: -2.3 }, { x: -4, y: -2.1 }],
  crew: 3,
  lineStiffness: 2.5e5,
  lineBreakingLoad: 60e3,
};
