// Debug overlay (Tab): force arrows per World.lastForces label, velocity vectors
// over ground vs through water, rudder angle, CLR/CE markers.
// Prop handedness and prop-walk arrows appear ONLY in explicit dev mode (PLAN.md §0).
// Owner: render-ui stream.

import type { Vec2 } from '../core/math';
import { bodyToWorld, KNOT } from '../core/math';
import type { ForceContribution } from '../core/types';
import type { World } from '../physics/world';
import type { Camera } from './camera';

const LABEL_COLORS: Record<string, string> = {
  hull: '#ffd166',
  resistance: '#ff9f1c',
  keel: '#f4a261',
  rudder: '#ef476f',
  prop: '#06d6a0',
  propulsion: '#06d6a0',
  propwalk: '#b388ff',
  thruster: '#4cc9f0',
  bowThruster: '#4cc9f0',
  sternThruster: '#4895ef',
  wind: '#e0e0e0',
  windage: '#e0e0e0',
  line: '#ffbe0b',
  contact: '#ff595e',
};

function colorFor(label: string): string {
  if (LABEL_COLORS[label]) return LABEL_COLORS[label]!;
  let h = 0;
  for (let i = 0; i < label.length; i++) h = (h * 31 + label.charCodeAt(i)) % 360;
  return `hsl(${h},80%,65%)`;
}

/** Forces that would reveal prop handedness. Hidden unless dev mode. */
export const revealsHandedness = (label: string): boolean => /walk/i.test(label);

export function visibleForces(forces: ForceContribution[], devMode: boolean): ForceContribution[] {
  return devMode ? forces : forces.filter((f) => !revealsHandedness(f.label));
}

function arrow(ctx: CanvasRenderingContext2D, from: Vec2, v: Vec2, color: string, lw: number, head: number): void {
  const L = Math.hypot(v.x, v.y);
  if (L < 1e-3) return;
  const to = { x: from.x + v.x, y: from.y + v.y };
  const ux = v.x / L, uy = v.y / L;
  const h = Math.min(head, L * 0.5);
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = lw;
  ctx.beginPath();
  ctx.moveTo(from.x, from.y);
  ctx.lineTo(to.x - ux * h * 0.8, to.y - uy * h * 0.8);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(to.x, to.y);
  ctx.lineTo(to.x - ux * h - uy * h * 0.45, to.y - uy * h + ux * h * 0.45);
  ctx.lineTo(to.x - ux * h + uy * h * 0.45, to.y - uy * h - ux * h * 0.45);
  ctx.closePath();
  ctx.fill();
}

interface ScreenLabel { at: Vec2; text: string; color: string }

/** World-space part. Returns labels to draw in screen space afterwards. */
export function drawDebugWorld(ctx: CanvasRenderingContext2D, world: World, px: number, devMode: boolean): ScreenLabel[] {
  const { boat: s, cfg, env, t } = world;
  const labels: ScreenLabel[] = [];
  const toW = (b: Vec2): Vec2 => {
    const w = bodyToWorld(b, s.heading);
    return { x: s.pos.x + w.x, y: s.pos.y + w.y };
  };
  // 0.05 m/s² of acceleration → 1 m of arrow; clamp to keep the picture readable.
  const scaleN = 1 / (cfg.mass * 0.05);
  const maxL = cfg.loa * 1.5;

  for (const f of visibleForces(world.lastForces, devMode)) {
    const mag = Math.hypot(f.fx, f.fy);
    if (mag < 1) continue;
    const L = Math.min(maxL, mag * scaleN);
    const dirW = bodyToWorld({ x: (f.fx / mag) * L, y: (f.fy / mag) * L }, s.heading);
    const from = toW(f.at ?? { x: 0, y: 0 });
    const color = colorFor(f.label);
    arrow(ctx, from, dirW, color, 2 * px, Math.max(0.4, 8 * px));
    labels.push({ at: { x: from.x + dirW.x, y: from.y + dirW.y }, text: `${f.label} ${fmtN(mag)}`, color });
  }

  // Velocity vectors: 5 m of arrow per m/s (≈ 10 kn → 26 m).
  const vg = bodyToWorld({ x: s.u, y: s.v }, s.heading);
  const cur = env.currentAt(s.pos, t);
  const vw = { x: vg.x - cur.x, y: vg.y - cur.y };
  const k = 5;
  arrow(ctx, s.pos, { x: vg.x * k, y: vg.y * k }, '#7CFC00', 2.5 * px, Math.max(0.5, 10 * px));
  arrow(ctx, s.pos, { x: vw.x * k, y: vw.y * k }, '#00e5ff', 2.5 * px, Math.max(0.5, 10 * px));
  arrow(ctx, s.pos, { x: cur.x * k, y: cur.y * k }, '#4361ee', 1.5 * px, Math.max(0.4, 8 * px));
  labels.push({ at: { x: s.pos.x + vg.x * k, y: s.pos.y + vg.y * k }, text: `SOG ${(Math.hypot(vg.x, vg.y) / KNOT).toFixed(2)} kn`, color: '#7CFC00' });
  labels.push({ at: { x: s.pos.x + vw.x * k, y: s.pos.y + vw.y * k }, text: `through water ${(Math.hypot(vw.x, vw.y) / KNOT).toFixed(2)} kn`, color: '#00e5ff' });

  // Rudder blade (actual) and wheel command (ghost).
  const chord = Math.sqrt(cfg.rudder.area / cfg.rudder.aspectRatio) * 1.6;
  const pivot = toW({ x: cfg.rudder.x, y: 0 });
  const blade = (ang: number): Vec2 => bodyToWorld({ x: -Math.cos(ang) * chord, y: Math.sin(ang) * chord }, s.heading);
  ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(239,71,111,0.4)';
  ctx.lineWidth = 3 * px;
  const cmd = blade(world.controls.wheel * cfg.rudder.maxAngle);
  ctx.beginPath();
  ctx.moveTo(pivot.x, pivot.y);
  ctx.lineTo(pivot.x + cmd.x, pivot.y + cmd.y);
  ctx.stroke();
  ctx.strokeStyle = '#ef476f';
  ctx.lineWidth = 4 * px;
  const act = blade(s.act.rudderAngle);
  ctx.beginPath();
  ctx.moveTo(pivot.x, pivot.y);
  ctx.lineTo(pivot.x + act.x, pivot.y + act.y);
  ctx.stroke();
  ctx.lineCap = 'butt';
  labels.push({ at: { x: pivot.x + act.x, y: pivot.y + act.y }, text: `rudder ${((s.act.rudderAngle * 180) / Math.PI).toFixed(0)}°`, color: '#ef476f' });

  // CLR (keel) and windage CE markers.
  marker(ctx, toW({ x: cfg.keel.x, y: 0 }), '#f4a261', px);
  labels.push({ at: toW({ x: cfg.keel.x, y: -cfg.beam * 0.9 }), text: 'CLR', color: '#f4a261' });
  marker(ctx, toW({ x: cfg.windage.ceX, y: 0 }), '#e0e0e0', px);
  labels.push({ at: toW({ x: cfg.windage.ceX, y: cfg.beam * 0.9 }), text: 'CE', color: '#e0e0e0' });
  return labels;
}

function marker(ctx: CanvasRenderingContext2D, p: Vec2, color: string, px: number): void {
  const r = Math.max(0.15, 4 * px);
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.5 * px;
  ctx.beginPath();
  ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
  ctx.moveTo(p.x - r * 1.6, p.y);
  ctx.lineTo(p.x + r * 1.6, p.y);
  ctx.moveTo(p.x, p.y - r * 1.6);
  ctx.lineTo(p.x, p.y + r * 1.6);
  ctx.stroke();
}

/** Screen-space part: arrow labels and a force table. Transform must be dpr-scaled identity. */
export function drawDebugScreen(ctx: CanvasRenderingContext2D, world: World, cam: Camera, labels: ScreenLabel[], devMode: boolean): void {
  ctx.font = '11px ui-monospace, monospace';
  ctx.textBaseline = 'middle';
  for (const l of labels) {
    const p = cam.worldToScreen(l.at);
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    const w = ctx.measureText(l.text).width;
    ctx.fillRect(p.x + 4, p.y - 7, w + 6, 14);
    ctx.fillStyle = l.color;
    ctx.fillText(l.text, p.x + 7, p.y);
  }

  const rows: [string, string][] = visibleForces(world.lastForces, devMode).map((f) => [f.label, `${fmtN(Math.hypot(f.fx, f.fy))}  N·m ${f.n.toFixed(0)}`]);
  const a = world.boat.act;
  rows.push(['gear', `${a.gear}  shaft ${(a.shaftRps * 60).toFixed(0)} rpm`]);
  rows.push(['thrust', fmtN(a.propThrust)]);
  rows.push(['wash', `${a.propWashSpeed.toFixed(2)} m/s`]);
  if (devMode) rows.push(['DEV prop', `${world.cfg.propeller.handedness}-handed`]);
  const x = cam.width - 250, y0 = 12;
  ctx.fillStyle = 'rgba(0,0,0,0.55)';
  ctx.fillRect(x - 8, y0 - 6, 246, rows.length * 15 + 26);
  ctx.fillStyle = '#fff';
  ctx.fillText(devMode ? 'DEBUG (dev mode)' : 'DEBUG', x, y0 + 4);
  rows.forEach(([k, v], i) => {
    ctx.fillStyle = k.startsWith('DEV') ? '#ff79c6' : colorFor(k);
    ctx.fillText(k, x, y0 + 20 + i * 15);
    ctx.fillStyle = '#ddd';
    ctx.fillText(v, x + 80, y0 + 20 + i * 15);
  });
}

function fmtN(n: number): string {
  const a = Math.abs(n);
  return a >= 1000 ? `${(n / 1000).toFixed(2)} kN` : `${n.toFixed(0)} N`;
}
