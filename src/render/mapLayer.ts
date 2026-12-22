// Static map drawing: land, quays, pontoons, piles, bollards, berths, moored boats.
// Owner: render-ui stream. Draws in world coordinates (camera transform applied).

import type { Vec2 } from '../core/math';
import { bodyToWorld } from '../core/math';
import type { MapData, MooredBoat, Polygon } from '../core/types';
import { mooredBoatShape } from '../physics/contact';

export const COLORS = {
  water: '#145a74',
  land: '#5f6b4e',
  landEdge: '#3f4a33',
  quay: '#8a8478',
  quayEdge: '#5b564d',
  pontoon: '#b59a6c',
  pontoonEdge: '#7b6440',
  pile: '#3b2f22',
  bollard: '#1b1b1b',
  berth: 'rgba(255,255,255,0.35)',
  target: '#5cf08a',
};

const outlineCache = new WeakMap<MooredBoat, ReturnType<typeof mooredBoatShape>>();

/** Moored-boat shape (body frame), identical to its collider. */
function shapeOf(m: MooredBoat): ReturnType<typeof mooredBoatShape> {
  let o = outlineCache.get(m);
  if (!o) {
    o = mooredBoatShape(m);
    outlineCache.set(m, o);
  }
  return o;
}

export function mooredOutline(m: MooredBoat): Vec2[] {
  return shapeOf(m).hull;
}

export function tracePoly(ctx: CanvasRenderingContext2D, p: Polygon): void {
  if (p.length < 2) return;
  ctx.beginPath();
  ctx.moveTo(p[0]!.x, p[0]!.y);
  for (let i = 1; i < p.length; i++) ctx.lineTo(p[i]!.x, p[i]!.y);
  ctx.closePath();
}

export function drawMap(ctx: CanvasRenderingContext2D, map: MapData, opts: { t: number; px: number }): void {
  const { px } = opts; // metres per css pixel, for hairlines

  // Berths (under everything solid so pontoons overlap their edges cleanly).
  for (const b of map.berths) {
    const isTarget = b.id === map.targetBerthId;
    tracePoly(ctx, b.zone);
    if (isTarget) {
      const pulse = 0.18 + 0.1 * Math.sin(opts.t * 3);
      ctx.fillStyle = `rgba(92,240,138,${pulse})`;
      ctx.fill();
      ctx.strokeStyle = COLORS.target;
      ctx.lineWidth = 2 * px;
    } else {
      ctx.strokeStyle = COLORS.berth;
      ctx.lineWidth = 1 * px;
    }
    ctx.setLineDash([6 * px, 4 * px]);
    ctx.stroke();
    ctx.setLineDash([]);
    if (isTarget) drawHeadingArrow(ctx, centroid(b.zone), b.heading, px);
  }

  fillPolys(ctx, map.land, COLORS.land, COLORS.landEdge, 2 * px);
  fillPolys(ctx, map.quays, COLORS.quay, COLORS.quayEdge, 2 * px);
  fillPolys(ctx, map.pontoons, COLORS.pontoon, COLORS.pontoonEdge, 1.5 * px);
  drawPlanks(ctx, map.pontoons, px);

  for (const p of map.piles) {
    ctx.beginPath();
    ctx.arc(p.pos.x, p.pos.y, p.radius, 0, Math.PI * 2);
    ctx.fillStyle = COLORS.pile;
    ctx.fill();
    ctx.strokeStyle = '#000';
    ctx.lineWidth = px;
    ctx.stroke();
  }
  ctx.fillStyle = COLORS.bollard;
  for (const b of map.bollards) {
    ctx.beginPath();
    ctx.arc(b.x, b.y, Math.max(0.15, 2 * px), 0, Math.PI * 2);
    ctx.fill();
  }

  // Mooring buoys: white ball with a dark pick-up ring.
  for (const b of map.buoys ?? []) {
    const r = Math.max(b.radius, 4 * px);
    ctx.fillStyle = '#f3f1ea';
    ctx.beginPath();
    ctx.arc(b.pos.x, b.pos.y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#d9480f';
    ctx.lineWidth = Math.max(0.08, 1.5 * px);
    ctx.stroke();
    ctx.strokeStyle = '#333';
    ctx.lineWidth = Math.max(0.05, 1 * px);
    ctx.beginPath();
    ctx.arc(b.pos.x, b.pos.y, r * 0.4, 0, Math.PI * 2);
    ctx.stroke();
  }

  for (const m of map.mooredBoats) {
    const shape = shapeOf(m);
    const toW = (v: Vec2): Vec2 => {
      const w = bodyToWorld(v, m.heading);
      return { x: m.pos.x + w.x, y: m.pos.y + w.y };
    };
    for (const extra of [shape.bowsprit, shape.davits]) {
      if (!extra) continue;
      tracePoly(ctx, extra.map(toW));
      ctx.fillStyle = '#9aa3a8';
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.6)';
      ctx.lineWidth = px;
      ctx.stroke();
    }
    const local = shape.hull;
    const hull = local.map(toW);
    tracePoly(ctx, hull);
    ctx.fillStyle = m.color ?? '#d9d4c7';
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.6)';
    ctx.lineWidth = px;
    ctx.stroke();
    // Deckhouse hint.
    const loa = local.length ? -2 * local[0]!.x : 10; // outline starts at the stern
    drawDeckhouse(ctx, m.pos, m.heading, loa, px);
  }
}

function fillPolys(ctx: CanvasRenderingContext2D, polys: Polygon[], fill: string, edge: string, lw: number): void {
  for (const p of polys) {
    tracePoly(ctx, p);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = edge;
    ctx.lineWidth = lw;
    ctx.stroke();
  }
}

/** Planking: thin lines across each pontoon's short axis. */
function drawPlanks(ctx: CanvasRenderingContext2D, polys: Polygon[], px: number): void {
  if (px > 0.25) return; // too zoomed out to see
  ctx.strokeStyle = 'rgba(80,60,30,0.35)';
  ctx.lineWidth = px;
  for (const p of polys) {
    if (p.length < 3) continue;
    // Longest edge gives the pontoon axis.
    let best = 0, ax = { x: 1, y: 0 };
    for (let i = 0; i < p.length; i++) {
      const a = p[i]!, b = p[(i + 1) % p.length]!;
      const l = Math.hypot(b.x - a.x, b.y - a.y);
      if (l > best) { best = l; ax = { x: (b.x - a.x) / l, y: (b.y - a.y) / l }; }
    }
    let lo = Infinity, hi = -Infinity, wlo = Infinity, whi = -Infinity;
    for (const v of p) {
      const s = v.x * ax.x + v.y * ax.y, w = -v.x * ax.y + v.y * ax.x;
      lo = Math.min(lo, s); hi = Math.max(hi, s); wlo = Math.min(wlo, w); whi = Math.max(whi, w);
    }
    ctx.save();
    tracePoly(ctx, p);
    ctx.clip();
    ctx.beginPath();
    for (let s = lo + 0.6; s < hi; s += 0.6) {
      ctx.moveTo(s * ax.x - wlo * ax.y, s * ax.y + wlo * ax.x);
      ctx.lineTo(s * ax.x - whi * ax.y, s * ax.y + whi * ax.x);
    }
    ctx.stroke();
    ctx.restore();
  }
}

function drawDeckhouse(ctx: CanvasRenderingContext2D, pos: Vec2, heading: number, loa: number, px: number): void {
  ctx.save();
  ctx.translate(pos.x, pos.y);
  ctx.rotate(heading);
  ctx.fillStyle = 'rgba(0,0,0,0.12)';
  ctx.fillRect(-loa * 0.18, -loa * 0.08, loa * 0.3, loa * 0.16);
  ctx.fillStyle = '#333';
  ctx.beginPath();
  ctx.arc(loa * 0.12, 0, Math.max(0.08, px * 1.5), 0, Math.PI * 2); // mast
  ctx.fill();
  ctx.restore();
}

function drawHeadingArrow(ctx: CanvasRenderingContext2D, c: Vec2, heading: number, px: number): void {
  const L = 3;
  const d = { x: Math.cos(heading), y: Math.sin(heading) };
  const n = { x: -d.y, y: d.x };
  ctx.strokeStyle = COLORS.target;
  ctx.fillStyle = COLORS.target;
  ctx.lineWidth = 2 * px;
  ctx.beginPath();
  ctx.moveTo(c.x - d.x * L, c.y - d.y * L);
  ctx.lineTo(c.x + d.x * L, c.y + d.y * L);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(c.x + d.x * (L + 1), c.y + d.y * (L + 1));
  ctx.lineTo(c.x + d.x * L + n.x * 0.6, c.y + d.y * L + n.y * 0.6);
  ctx.lineTo(c.x + d.x * L - n.x * 0.6, c.y + d.y * L - n.y * 0.6);
  ctx.closePath();
  ctx.fill();
}

export function centroid(p: Polygon): Vec2 {
  let x = 0, y = 0;
  for (const v of p) { x += v.x; y += v.y; }
  return { x: x / Math.max(1, p.length), y: y / Math.max(1, p.length) };
}
