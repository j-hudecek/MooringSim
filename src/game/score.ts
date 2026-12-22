// Mooring score (out of 1000), shown on the finish card.
//  - Time: against a par built from the "reference run" of driving straight
//    from the start to the berth at hull speed (i.e. ramming the pier at full
//    speed). Par allows for slowing down, manoeuvring and line handling.
//  - Contacts: touches and bumps cost points.
//  - Crew (lines mode): how many commands you gave compared to the fewest
//    that would do; parted lines cost points.
// Pure: no DOM.

import { KNOT } from '../core/math';
import type { BoatConfig } from '../core/types';

export interface ScoreInput {
  mode: 'precision' | 'lines';
  /** Time to finish, s. */
  seconds: number;
  /** Straight-line distance from the start to the berth, m. */
  distance: number;
  cfg: Pick<BoatConfig, 'lwl'>;
  touches: number;
  bumps: number;
  /** Lines mode only. */
  crewCommands?: number;
  idealCommands?: number;
  partedLines?: number;
}

export interface ScorePart {
  label: string;
  points: number;
  max: number;
  detail: string;
}

export interface Score {
  total: number;
  max: number;
  parts: ScorePart[];
  /** Seconds the reference run (straight in at hull speed) would take. */
  referenceSeconds: number;
}

/** Displacement hull speed, m/s: 1.34·√(LWL in ft) knots. */
export const hullSpeed = (lwl: number): number => 1.34 * Math.sqrt(lwl / 0.3048) * KNOT;

/** Par = PAR_FACTOR × reference time + slack for the final manoeuvre (and line handling). */
export const PAR_FACTOR = 4;
export const PAR_EXTRA = { precision: 20, lines: 45 } as const;

const WEIGHTS = {
  precision: { time: 500, contacts: 500, crew: 0, touch: 50, bump: 150 },
  lines: { time: 400, contacts: 300, crew: 300, touch: 30, bump: 100 },
} as const;
const PARTED_PENALTY = 75;

export const formatTime = (s: number): string => `${Math.floor(s / 60)}:${Math.round(s % 60).toString().padStart(2, '0')}`;

export function computeScore(x: ScoreInput): Score {
  const w = WEIGHTS[x.mode];
  const ref = x.distance / hullSpeed(x.cfg.lwl);
  const par = PAR_FACTOR * ref + PAR_EXTRA[x.mode];
  const parts: ScorePart[] = [];

  const timePts = Math.round(w.time * Math.min(1, par / Math.max(1, x.seconds)));
  parts.push({ label: 'Time', points: timePts, max: w.time, detail: `${formatTime(x.seconds)} (par ${formatTime(par)}; straight in at full speed ${formatTime(ref)})` });

  const contactPts = Math.max(0, w.contacts - w.touch * x.touches - w.bump * x.bumps);
  const plural = (n: number, s: string, p = `${s}s`) => `${n} ${n === 1 ? s : p}`;
  parts.push({ label: 'Contacts', points: contactPts, max: w.contacts, detail: `${plural(x.touches, 'touch', 'touches')}, ${plural(x.bumps, 'bump')}` });

  if (w.crew > 0) {
    const cmds = Math.max(1, x.crewCommands ?? 0);
    const ideal = x.idealCommands ?? 4;
    const parted = x.partedLines ?? 0;
    const crewPts = Math.max(0, Math.round(w.crew * Math.min(1, ideal / cmds)) - PARTED_PENALTY * parted);
    parts.push({ label: 'Crew work', points: crewPts, max: w.crew, detail: `${plural(cmds, 'command')} (${ideal} would do)${parted ? `, ${plural(parted, 'parted line')}` : ''}` });
  }

  return { total: parts.reduce((a, p) => a + p.points, 0), max: w.time + w.contacts + w.crew, parts, referenceSeconds: ref };
}
