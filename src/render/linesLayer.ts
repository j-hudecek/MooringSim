// Lines mode overlay: shore cleats and bollards, deck stations, mooring lines
// (sagging when slack, coloured by load), and crew members. Owner: render-ui.

import type { Vec2 } from '../core/math';
import type { BoatState } from '../core/types';
import type { Crew, CrewMember } from '../game/crew';
import { HOOK_REACH, LASSO_REACH, lineLengthAvailable } from '../game/crew';
import type { MooringLine } from '../physics/lines';
import { boatPointWorld, lineBreakingLoad, lineSpan } from '../physics/lines';
import type { Camera } from './camera';

export const CREW_COLORS = ['#ff9f1c', '#2ec4b6', '#e71d36', '#9b5de5', '#f15bb5', '#00bbf9'];

export interface LinesView {
  crew: Crew;
  selected: number | null;
  selectedLine: number | null;
}

/** Hit radius in metres for clickable items: at least `minPx` css px on screen. */
export const hitRadius = (m: number, px: number, minPx = 12): number => Math.max(m, minPx * px);

/** What a crew member carries: the cleat whose line they have in hand. */
export function carrying(m: CrewMember): string | null {
  const t = m.task;
  if (m.holding) return m.holding;
  if (m.lead) return m.lead;
  if (t && 'carry' in t && t.carry && (t.kind === 'shoreWalk' || t.kind === 'makeFast')) return t.carry;
  return null;
}

export function drawLinesWorld(ctx: CanvasRenderingContext2D, s: BoatState, v: LinesView, px: number): void {
  const { crew } = v;
  const cfg = crew.cfg;
  const sel = v.selected !== null ? crew.members[v.selected] : undefined;
  const selStation = sel?.aboard && sel.station ? crew.station(sel.station) : undefined;
  const standAt = selStation ? boatPointWorld(s, selStation.pos) : null;
  const reachFrom = selStation && selStation.id !== 'cockpit' ? standAt : null;
  // Where the line would be led from: the cleat whose line they carry, else their own.
  const leadSt = sel?.aboard && sel.lead ? crew.station(sel.lead) : undefined;
  const lineFrom = leadSt ? boatPointWorld(s, leadSt.pos) : reachFrom;
  const avail = lineLengthAvailable(cfg);

  // Piles within lasso reach of a selected crew member on deck.
  if (standAt && lineFrom) {
    for (const q of crew.geo.piles) {
      const gap = Math.hypot(q.pos.x - standAt.x, q.pos.y - standAt.y) - q.radius;
      if (gap > 3 * LASSO_REACH) continue;
      ctx.strokeStyle = gap <= LASSO_REACH ? 'rgba(6,214,160,0.95)' : 'rgba(255,255,255,0.4)';
      ctx.lineWidth = 1.5 * px;
      ctx.beginPath();
      ctx.arc(q.pos.x, q.pos.y, q.radius + Math.max(0.15, 3 * px), 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  // Shore cleats / bollards.
  for (const c of crew.geo.cleats) {
    const inReach = lineFrom && Math.hypot(c.pos.x - lineFrom.x, c.pos.y - lineFrom.y) <= avail;
    const r = Math.max(c.kind === 'bollard' ? 0.28 : 0.16, (c.kind === 'bollard' ? 3 : 2.2) * px);
    ctx.fillStyle = c.kind === 'bollard' ? '#2b2b2b' : '#4a4a4a';
    ctx.beginPath();
    ctx.arc(c.pos.x, c.pos.y, r, 0, Math.PI * 2);
    ctx.fill();
    if (inReach) {
      ctx.strokeStyle = 'rgba(6,214,160,0.9)';
      ctx.lineWidth = 1.5 * px;
      ctx.beginPath();
      ctx.arc(c.pos.x, c.pos.y, r + 3 * px, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  // Buoys within boat-hook reach of a selected bow hand.
  if (reachFrom && selStation && selStation.pos.x > 0.25 * cfg.loa) {
    for (const b of crew.geo.buoys) {
      const d = Math.hypot(b.x - reachFrom.x, b.y - reachFrom.y);
      if (d > 4 * HOOK_REACH) continue;
      ctx.strokeStyle = d <= HOOK_REACH ? 'rgba(6,214,160,0.95)' : 'rgba(255,255,255,0.45)';
      ctx.lineWidth = 1.5 * px;
      ctx.setLineDash([4 * px, 3 * px]);
      ctx.beginPath();
      ctx.arc(reachFrom.x, reachFrom.y, HOOK_REACH, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      break;
    }
  }

  // Mooring lines.
  for (const l of crew.lines.lines) drawLine(ctx, s, l, lineBreakingLoad(cfg), px, l.id === v.selectedLine);

  // Lines in hand (ashore, or carried along the deck): a loose bight from the deck cleat to the crew member.
  for (const m of crew.members) {
    const c = carrying(m);
    if (!c) continue;
    const st = crew.station(c);
    if (!st) continue;
    drawRope(ctx, boatPointWorld(s, st.pos), crew.worldPos(s, m), m.aboard ? 0.4 : 1.2, 'rgba(240,240,220,0.75)', 1.6 * px, true, px);
  }

  // Deck cleats and stations.
  for (const st of crew.stations) {
    const p = boatPointWorld(s, st.pos);
    const isCleat = st.id !== 'cockpit';
    if (isCleat) {
      ctx.fillStyle = '#333';
      const r = Math.max(0.1, 1.8 * px);
      ctx.fillRect(p.x - r, p.y - r, 2 * r, 2 * r);
    }
    if (sel && (sel.aboard || isCleat)) {
      ctx.strokeStyle = sel.station === st.id ? 'rgba(255,209,102,0.95)' : 'rgba(255,255,255,0.6)';
      ctx.lineWidth = 1.4 * px;
      ctx.beginPath();
      ctx.arc(p.x, p.y, hitRadius(0.45, px, 8), 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  // Crew.
  for (const m of crew.members) {
    const p = crew.worldPos(s, m);
    const r = Math.max(0.3, 5 * px);
    ctx.fillStyle = CREW_COLORS[m.id % CREW_COLORS.length]!;
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = m.id === v.selected ? '#ffffff' : 'rgba(0,0,0,0.6)';
    ctx.lineWidth = (m.id === v.selected ? 2.5 : 1) * px;
    ctx.stroke();
  }
}

/** Crew numbers, drawn in screen space so they stay upright. */
export function drawLinesScreen(ctx: CanvasRenderingContext2D, cam: Camera, s: BoatState, v: LinesView): void {
  ctx.font = 'bold 10px ui-monospace, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const m of v.crew.members) {
    const q = cam.worldToScreen(v.crew.worldPos(s, m));
    ctx.fillStyle = '#081822';
    ctx.fillText(String(m.id + 1), q.x, q.y + 0.5);
  }
  ctx.textAlign = 'start';
  ctx.textBaseline = 'alphabetic';
}

function drawLine(ctx: CanvasRenderingContext2D, s: BoatState, l: MooringLine, breaking: number, px: number, selected: boolean): void {
  const a = boatPointWorld(s, l.boatPoint);
  const slack = Math.max(0, l.length - lineSpan(s, l));
  const load = Math.min(1, l.tension / breaking);
  // White when slack/light, through yellow to red near the breaking load.
  const col = load < 0.02 ? 'rgba(245,245,230,0.95)' : `hsl(${Math.round(55 - 55 * Math.min(1, load / 0.6))}, 95%, ${Math.round(70 - 15 * load)}%)`;
  if (selected) drawRope(ctx, a, l.anchor, slack, 'rgba(255,209,102,0.45)', 6 * px, false, px);
  drawRope(ctx, a, l.anchor, slack, col, Math.max(0.03, 2 * px), false, px);
}

/** A rope between two points, bowed sideways by its slack (seen from above it floats in a curve). */
function drawRope(ctx: CanvasRenderingContext2D, a: Vec2, b: Vec2, slack: number, color: string, width: number, dashed: boolean, px: number): void {
  const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1;
  const sag = Math.min(d * 0.4, Math.sqrt(Math.max(0, slack) * d) * 0.6);
  const mx = (a.x + b.x) / 2 - (dy / d) * sag, my = (a.y + b.y) / 2 + (dx / d) * sag;
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  if (dashed) ctx.setLineDash([3 * px, 2 * px]);
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.quadraticCurveTo(mx, my, b.x, b.y);
  ctx.stroke();
  if (dashed) ctx.setLineDash([]);
}
