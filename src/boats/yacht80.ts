// 80 ft superyacht-class sloop, hydraulic steering, bow + stern thrusters. PLAN.md §4.
import { DEG } from '../core/math';
import type { BoatConfig } from '../core/types';
import { yachtOutline, yachtStrips } from './geometry';

const loa = 24.4, lwl = 21.5, beam = 6.0, mass = 50000;

export const yacht80: BoatConfig = {
  id: 'yacht80',
  name: '80 ft sloop',
  loa, lwl, beam, mass,
  inertiaZ: mass * (0.25 * loa) ** 2,
  addedMass: { surge: 0.06, sway: 0.8, yaw: 0.45 },
  maxDraft: 3.5,
  outline: yachtOutline(loa, beam),
  strips: yachtStrips(lwl, 1.1, { x: 0.8, chord: 3.0, draft: 3.5 }, { x: -9.0, chord: 1.1, draft: 2.8 }),
  hydro: { crossFlowCd: 1.0, formFactor: 1.25, waveCoeff: 5, asternFactor: 1.3 },
  keel: { x: 0.8, area: 7.5, aspectRatio: 1.4, stallAngle: 20 * DEG },
  rudder: { x: -9.0, area: 2.6, aspectRatio: 2.6, stallAngle: 25 * DEG, endPlateFactor: 1.5, maxAngle: 35 * DEG, rate: 4.5 * DEG, washFraction: 0.4, reverseEffectiveness: 0.5 },
  engine: { maxRps: 2600 / 60 / 2.8, idleRps: 700 / 60 / 2.8, rpmTau: 1.2, gearDelay: 1.5 },
  propeller: { x: -5.2, diameter: 0.8, handedness: 'right', drive: 'shaft', kt0: 0.193, asternEfficiency: 0.6, walkAhead: 0.03, walkAstern: 0.1, walkFadeSpeed: 0.75, wakeFraction: 0.18, ktZeroJ: 0.7 },
  bowThruster: { x: 11.0, maxThrust: 9000, proportional: true, spoolTau: 0.4, maxContinuous: 180, fadeSpeed: 2.0 },
  sternThruster: { x: -10.5, maxThrust: 6000, proportional: true, spoolTau: 0.4, maxContinuous: 180, fadeSpeed: 2.0 },
  windage: { sideArea: 82, frontArea: 22, ceX: 2.2 },
  cleats: [
    { id: 'bowP', pos: { x: 11.6, y: 0.7 } }, { id: 'bowS', pos: { x: 11.6, y: -0.7 } },
    { id: 'midP', pos: { x: 0, y: 2.9 } }, { id: 'midS', pos: { x: 0, y: -2.9 } },
    { id: 'sternP', pos: { x: -11.8, y: 2.0 } }, { id: 'sternS', pos: { x: -11.8, y: -2.0 } },
  ],
  fenders: [6, 2, -2, -6].flatMap((x) => [{ x, y: 2.9 }, { x, y: -2.9 }]),
  crew: 4,
  lineStiffness: 5e5,
  lineBreakingLoad: 120e3,
};
