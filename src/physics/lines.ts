// Mooring lines (PLAN.md §3.11): elastic ropes from a boat cleat to a fixed
// shore point (bollard, cleat, mooring buoy). Tension-only spring-damper with
// the stiffness of a nylon dock line (k = EA / L); a line parts above its
// breaking load. Pure physics: no DOM, no randomness.

import type { Vec2 } from '../core/math';
import { bodyToWorld, worldToBody } from '../core/math';
import type { BoatConfig, BoatState, ForceContribution, PhysicsModel } from '../core/types';

/** Defaults for a 12–14 mm nylon dock line on a ~10 m boat; boats override via config. */
export const DEFAULT_LINE_EA = 1.2e5; // N per unit strain
export const DEFAULT_BREAKING_LOAD = 30e3; // N
/** Damping ratio of the line + boat mass system (nylon is lossy). */
const DAMPING_RATIO = 0.25;
/** Shortest a line can be hauled to, m. */
export const MIN_LINE_LENGTH = 0.6;

export interface MooringLine {
  id: number;
  /** Boat cleat id and its body-frame position. */
  cleatId: string;
  boatPoint: Vec2;
  /** Fixed world anchor (bollard, shore cleat, buoy). */
  anchor: Vec2;
  anchorLabel: string;
  /** Unstretched length, m. */
  length: number;
  /** Tension from the last step, N. */
  tension: number;
}

export interface LineEvent {
  t: number;
  kind: 'parted';
  line: MooringLine;
  load: number;
}

export interface LineState {
  lines: MooringLine[];
  events: LineEvent[];
  nextId: number;
}

export const createLineState = (): LineState => ({ lines: [], events: [], nextId: 1 });

export const lineEA = (cfg: BoatConfig): number => cfg.lineStiffness ?? DEFAULT_LINE_EA;
export const lineBreakingLoad = (cfg: BoatConfig): number => cfg.lineBreakingLoad ?? DEFAULT_BREAKING_LOAD;

/** World position of a body-frame point. */
export function boatPointWorld(s: BoatState, p: Vec2): Vec2 {
  const w = bodyToWorld(p, s.heading);
  return { x: s.pos.x + w.x, y: s.pos.y + w.y };
}

/** Ground velocity of a body-frame point. */
export function boatPointVelocity(s: BoatState, p: Vec2): Vec2 {
  return bodyToWorld({ x: s.u - s.r * p.y, y: s.v + s.r * p.x }, s.heading);
}

/** Current straight-line distance from the cleat to the anchor. */
export function lineSpan(s: BoatState, l: MooringLine): number {
  const p = boatPointWorld(s, l.boatPoint);
  return Math.hypot(l.anchor.x - p.x, l.anchor.y - p.y);
}

export function addLine(ls: LineState, l: Omit<MooringLine, 'id' | 'tension'>): MooringLine {
  const line: MooringLine = { ...l, length: Math.max(MIN_LINE_LENGTH, l.length), id: ls.nextId++, tension: 0 };
  ls.lines.push(line);
  return line;
}

export function removeLine(ls: LineState, id: number): void {
  ls.lines = ls.lines.filter((l) => l.id !== id);
}

/** Tension (N) the line would carry in the given state, ≥ 0. */
export function lineTension(s: BoatState, cfg: BoatConfig, l: MooringLine): number {
  const p = boatPointWorld(s, l.boatPoint);
  const dx = l.anchor.x - p.x, dy = l.anchor.y - p.y;
  const d = Math.hypot(dx, dy);
  const stretch = d - l.length;
  if (stretch <= 0 || d < 1e-6) return 0;
  const k = lineEA(cfg) / l.length;
  const vel = boatPointVelocity(s, l.boatPoint);
  // Rate of stretch: the cleat moving away from the anchor.
  const rate = -(vel.x * dx + vel.y * dy) / d;
  const c = 2 * DAMPING_RATIO * Math.sqrt(k * cfg.mass);
  return Math.max(0, k * stretch + c * rate);
}

/**
 * Physics plug-in for a set of lines. Forces are computed in `update` (so a
 * line that parts this step carries no load) and returned by `forces`.
 */
export function linesModel(ls: LineState): PhysicsModel {
  let out: ForceContribution[] = [];
  return {
    id: 'lines',
    update({ state: s, cfg, t }) {
      out = [];
      const breaking = lineBreakingLoad(cfg);
      for (const l of [...ls.lines]) {
        const T = lineTension(s, cfg, l);
        l.tension = T;
        if (T > breaking) {
          ls.events.push({ t, kind: 'parted', line: l, load: T });
          removeLine(ls, l.id);
          continue;
        }
        if (T <= 0) continue;
        const p = boatPointWorld(s, l.boatPoint);
        const dx = l.anchor.x - p.x, dy = l.anchor.y - p.y;
        const d = Math.hypot(dx, dy);
        const f = worldToBody({ x: (T * dx) / d, y: (T * dy) / d }, s.heading);
        const r = l.boatPoint;
        out.push({ label: 'line', fx: f.x, fy: f.y, n: r.x * f.y - r.y * f.x, at: r });
      }
    },
    forces: () => out,
  };
}
