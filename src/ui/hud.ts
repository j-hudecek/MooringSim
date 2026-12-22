// Instrument HUD drawn in screen space on the main canvas. Owner: render-ui stream.
// Shows STW/SOG/heading, apparent-wind dial, current arrow, wheel vs rudder,
// lever with gear + RPM, and thruster heat (only for boats with thrusters).
// Never shows prop handedness (PLAN.md §0).

import type { Vec2 } from '../core/math';
import { bodyToWorld, KNOT, worldToBody } from '../core/math';
import type { World } from '../physics/world';
import type { Camera } from '../render/camera';

export interface HudExtras {
  autoCentre: boolean;
  autoNeutral?: boolean;
  paused: boolean;
  status?: string;
}

const PANEL = 'rgba(8,24,34,0.72)';
const TEXT = '#e8f4f8';
const DIM = 'rgba(232,244,248,0.55)';
const ACCENT = '#ffd166';

const deg = (r: number): number => (r * 180) / Math.PI;
/** Compass bearing (0 = north, clockwise) from a world angle (CCW from east). */
export const compass = (a: number): number => (((90 - deg(a)) % 360) + 360) % 360;

export function drawHud(ctx: CanvasRenderingContext2D, world: World, cam: Camera, x: HudExtras): void {
  const { boat: s, cfg, env, t, controls } = world;
  const H = cam.height;
  const vg = bodyToWorld({ x: s.u, y: s.v }, s.heading);
  const cur = env.currentAt(s.pos, t);
  const vwBody = worldToBody({ x: vg.x - cur.x, y: vg.y - cur.y }, s.heading);
  const sog = Math.hypot(vg.x, vg.y);
  const cog = sog > 0.05 ? compass(Math.atan2(vg.y, vg.x)) : NaN;

  const top = H - 168;
  panel(ctx, 10, top, 600, 158);

  // ── Digital readouts ──
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = DIM;
  ctx.font = '11px ui-monospace, monospace';
  ctx.fillText(cfg.name.toUpperCase(), 22, top + 20);
  const rows: [string, string][] = [
    ['STW', `${(vwBody.x / KNOT).toFixed(1)} kn`],
    ['SOG', `${(sog / KNOT).toFixed(1)} kn`],
    ['HDG', `${compass(s.heading).toFixed(0).padStart(3, '0')}°`],
    ['COG', Number.isNaN(cog) ? '---' : `${cog.toFixed(0).padStart(3, '0')}°`],
  ];
  rows.forEach(([k, v], i) => {
    ctx.fillStyle = DIM;
    ctx.font = '11px ui-monospace, monospace';
    ctx.fillText(k, 22, top + 46 + i * 28);
    ctx.fillStyle = TEXT;
    ctx.font = 'bold 20px ui-monospace, monospace';
    ctx.fillText(v, 56, top + 48 + i * 28);
  });

  // ── Apparent wind dial ──
  const tw = env.windAt(s.pos, t);
  const aw = { x: tw.x - vg.x, y: tw.y - vg.y };
  const awBody = worldToBody(aw, s.heading);
  const aws = Math.hypot(aw.x, aw.y);
  const awaFrom = Math.atan2(-awBody.y, -awBody.x); // where it comes FROM, rel. bow, + = port
  windDial(ctx, { x: 225, y: top + 82 }, 52, awaFrom, aws);

  // ── Current arrow (screen-oriented) ──
  const cs = Math.hypot(cur.x, cur.y);
  currentArrow(ctx, { x: 330, y: top + 82 }, 34, cs > 0.01 ? cam.screenAngle(Math.atan2(cur.y, cur.x)) : null, cs);

  // ── Wheel vs rudder ──
  rudderGauge(ctx, { x: 450, y: top + 92 }, 58, controls.wheel * cfg.rudder.maxAngle, s.act.rudderAngle, cfg.rudder.maxAngle, x.autoCentre);

  // ── Lever ──
  lever(ctx, { x: 560, y: top + 18 }, 120, controls.lever, s.act.gear, Math.abs(s.act.shaftRps) * 60, !!x.autoNeutral);

  // ── Thrusters (only if fitted) ──
  if (cfg.bowThruster || cfg.sternThruster) {
    const tx = 620, ty = top + 50;
    panel(ctx, tx, top, 150, 158);
    ctx.fillStyle = DIM;
    ctx.font = '11px ui-monospace, monospace';
    ctx.fillText('THRUSTER', tx + 12, top + 20);
    bar(ctx, tx + 12, ty + 70, 126, 10, s.act.thrusterHeat, s.act.thrusterHeat > 0.85 ? '#ff595e' : s.act.thrusterHeat > 0.6 ? ACCENT : '#4cc9f0');
    ctx.fillStyle = DIM;
    ctx.fillText(`heat ${(s.act.thrusterHeat * 100).toFixed(0)}%`, tx + 12, ty + 96);
    // Thermally locked out (optional Actuators.thrusterCutOut, set by propulsion).
    if (s.act.thrusterCutOut) {
      ctx.fillStyle = '#ff595e';
      ctx.font = 'bold 11px ui-monospace, monospace';
      ctx.fillText('CUT-OUT', tx + 80, ty + 96);
    }
    if (cfg.bowThruster) thrustMeter(ctx, tx + 12, ty - 6, 'BOW', s.act.bowThrust, ['Q', 'E']);
    if (cfg.sternThruster) thrustMeter(ctx, tx + 12, ty + 26, 'STERN', s.act.sternThrust, ['Z', 'C']);
  }

  if (x.paused || x.status) {
    ctx.font = 'bold 16px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = ACCENT;
    ctx.fillText(x.paused ? 'PAUSED (P)' : x.status!, cam.width / 2, 28);
    ctx.textAlign = 'start';
  }
}

/** A small keyboard key cap, centred at (x, y). */
function keyCap(ctx: CanvasRenderingContext2D, x: number, y: number, label: string): void {
  ctx.save();
  ctx.font = 'bold 9px ui-monospace, monospace';
  const w = Math.max(13, ctx.measureText(label).width + 6), h = 13;
  ctx.fillStyle = 'rgba(27,62,80,0.95)';
  ctx.strokeStyle = 'rgba(120,170,190,0.8)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(x - w / 2, y - h / 2, w, h, 3);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = TEXT;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, x, y + 0.5);
  ctx.restore();
}

function panel(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number): void {
  ctx.fillStyle = PANEL;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 8);
  ctx.fill();
}

function bar(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, v: number, color: string): void {
  ctx.fillStyle = 'rgba(255,255,255,0.12)';
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = color;
  ctx.fillRect(x, y, w * Math.max(0, Math.min(1, v)), h);
}

function thrustMeter(ctx: CanvasRenderingContext2D, x: number, y: number, label: string, v: number, keys: [string, string]): void {
  ctx.fillStyle = DIM;
  ctx.font = '10px ui-monospace, monospace';
  ctx.fillText(label, x, y);
  const w = 126, cx = x + w / 2;
  // Left key pushes the bow (or stern) to port: the left end of the meter.
  keyCap(ctx, x + 62, y - 4, keys[0]);
  ctx.fillText('◂ ▸', x + 76, y);
  keyCap(ctx, x + 108, y - 4, keys[1]);
  ctx.fillStyle = 'rgba(255,255,255,0.12)';
  ctx.fillRect(x, y + 4, w, 8);
  ctx.fillStyle = '#4cc9f0';
  // + = push bow to port = left on the meter.
  const len = (Math.max(-1, Math.min(1, v)) * w) / 2;
  ctx.fillRect(len > 0 ? cx - len : cx, y + 4, Math.abs(len), 8);
  ctx.fillStyle = TEXT;
  ctx.fillRect(cx - 0.5, y + 2, 1, 12);
}

function windDial(ctx: CanvasRenderingContext2D, c: Vec2, r: number, awa: number, aws: number): void {
  ctx.strokeStyle = DIM;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(c.x, c.y, r, 0, Math.PI * 2);
  ctx.stroke();
  // Port (red) / starboard (green) close-hauled sectors.
  for (const [sgn, col] of [[1, '#e63946'], [-1, '#2a9d8f']] as const) {
    ctx.strokeStyle = col;
    ctx.lineWidth = 4;
    ctx.beginPath();
    const a0 = -Math.PI / 2 - sgn * (20 * Math.PI) / 180, a1 = -Math.PI / 2 - sgn * (60 * Math.PI) / 180;
    ctx.arc(c.x, c.y, r - 3, Math.min(a0, a1), Math.max(a0, a1));
    ctx.stroke();
  }
  // Ticks every 30°.
  ctx.strokeStyle = DIM;
  ctx.lineWidth = 1;
  for (let i = 0; i < 12; i++) {
    const a = (i * Math.PI) / 6;
    ctx.beginPath();
    ctx.moveTo(c.x + Math.sin(a) * (r - 8), c.y - Math.cos(a) * (r - 8));
    ctx.lineTo(c.x + Math.sin(a) * r, c.y - Math.cos(a) * r);
    ctx.stroke();
  }
  // Boat silhouette, bow up.
  ctx.fillStyle = 'rgba(232,244,248,0.35)';
  ctx.beginPath();
  ctx.moveTo(c.x, c.y - r * 0.45);
  ctx.quadraticCurveTo(c.x + r * 0.2, c.y - r * 0.1, c.x + r * 0.13, c.y + r * 0.4);
  ctx.lineTo(c.x - r * 0.13, c.y + r * 0.4);
  ctx.quadraticCurveTo(c.x - r * 0.2, c.y - r * 0.1, c.x, c.y - r * 0.45);
  ctx.fill();
  // Arrow from the rim (where wind comes from) toward the centre. +awa = port = left.
  if (aws > 0.05) {
    const ex = -Math.sin(awa), ey = -Math.cos(awa);
    const tip = { x: c.x + ex * r * 0.5, y: c.y + ey * r * 0.5 };
    const tail = { x: c.x + ex * (r - 2), y: c.y + ey * (r - 2) };
    ctx.strokeStyle = ACCENT;
    ctx.fillStyle = ACCENT;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(tail.x, tail.y);
    ctx.lineTo(tip.x, tip.y);
    ctx.stroke();
    const nx = -ey, ny = ex;
    ctx.beginPath();
    ctx.moveTo(tip.x - ex * 2, tip.y - ey * 2);
    ctx.lineTo(tip.x + ex * 9 + nx * 5, tip.y + ey * 9 + ny * 5);
    ctx.lineTo(tip.x + ex * 9 - nx * 5, tip.y + ey * 9 - ny * 5);
    ctx.closePath();
    ctx.fill();
  }
  ctx.fillStyle = TEXT;
  ctx.font = 'bold 13px ui-monospace, monospace';
  ctx.textAlign = 'center';
  ctx.fillText(`${(aws / KNOT).toFixed(1)} kn`, c.x, c.y + r + 16);
  ctx.fillStyle = DIM;
  ctx.font = '10px ui-monospace, monospace';
  const a = Math.round(Math.abs(deg(awa)));
  ctx.fillText(`AWA ${a}° ${aws > 0.05 && a > 0 && a < 180 ? (awa > 0 ? 'P' : 'S') : ''}`, c.x, c.y - r - 6);
  ctx.textAlign = 'start';
}

function currentArrow(ctx: CanvasRenderingContext2D, c: Vec2, r: number, screenAng: number | null, speed: number): void {
  ctx.strokeStyle = DIM;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(c.x, c.y, r, 0, Math.PI * 2);
  ctx.stroke();
  if (screenAng !== null) {
    const ux = Math.cos(screenAng), uy = Math.sin(screenAng);
    const L = r * Math.min(0.9, 0.35 + speed * 0.4);
    ctx.strokeStyle = '#8fd3ff';
    ctx.fillStyle = '#8fd3ff';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(c.x - ux * L, c.y - uy * L);
    ctx.lineTo(c.x + ux * (L - 6), c.y + uy * (L - 6));
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(c.x + ux * L, c.y + uy * L);
    ctx.lineTo(c.x + ux * (L - 10) - uy * 6, c.y + uy * (L - 10) + ux * 6);
    ctx.lineTo(c.x + ux * (L - 10) + uy * 6, c.y + uy * (L - 10) - ux * 6);
    ctx.closePath();
    ctx.fill();
  }
  ctx.fillStyle = TEXT;
  ctx.font = 'bold 13px ui-monospace, monospace';
  ctx.textAlign = 'center';
  ctx.fillText(`${(speed / KNOT).toFixed(1)} kn`, c.x, c.y + r + 16);
  ctx.fillStyle = DIM;
  ctx.font = '10px ui-monospace, monospace';
  ctx.fillText('CURRENT', c.x, c.y - r - 6);
  ctx.textAlign = 'start';
}

function rudderGauge(ctx: CanvasRenderingContext2D, c: Vec2, r: number, wheelAng: number, rudderAng: number, max: number, autoCentre: boolean): void {
  // Semicircle above centre; + angle (to port) drawn to the left.
  const toScreen = (a: number): number => -Math.PI / 2 - (a / max) * (Math.PI / 2) * 0.9;
  ctx.strokeStyle = DIM;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(c.x, c.y, r, Math.PI, 0);
  ctx.stroke();
  ctx.strokeStyle = '#e63946';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(c.x, c.y, r - 3, toScreen(max), -Math.PI / 2 - 0.02);
  ctx.stroke();
  ctx.strokeStyle = '#2a9d8f';
  ctx.beginPath();
  ctx.arc(c.x, c.y, r - 3, -Math.PI / 2 + 0.02, toScreen(-max));
  ctx.stroke();
  const needle = (a: number, len: number, col: string, w: number): void => {
    const s = toScreen(a);
    ctx.strokeStyle = col;
    ctx.lineWidth = w;
    ctx.beginPath();
    ctx.moveTo(c.x, c.y);
    ctx.lineTo(c.x + Math.cos(s) * len, c.y + Math.sin(s) * len);
    ctx.stroke();
  };
  needle(wheelAng, r - 6, 'rgba(255,209,102,0.7)', 6);
  needle(rudderAng, r - 12, TEXT, 2.5);
  ctx.fillStyle = TEXT;
  ctx.beginPath();
  ctx.arc(c.x, c.y, 4, 0, Math.PI * 2);
  ctx.fill();
  ctx.font = '10px ui-monospace, monospace';
  ctx.textAlign = 'center';
  ctx.fillStyle = DIM;
  ctx.fillText('WHEEL / RUDDER', c.x, c.y - r - 8);
  ctx.fillStyle = ACCENT;
  ctx.fillText(`wheel ${deg(wheelAng).toFixed(0)}°`, c.x - 30, c.y + 18);
  ctx.fillStyle = TEXT;
  ctx.fillText(`rudder ${deg(rudderAng).toFixed(0)}°`, c.x + 34, c.y + 18);
  ctx.fillStyle = autoCentre ? '#06d6a0' : DIM;
  ctx.fillText(`auto-centre ${autoCentre ? 'ON' : 'off'} (R)`, c.x, c.y + 34);
  ctx.fillStyle = DIM;
  ctx.fillText('P', c.x - r - 6, c.y + 4);
  ctx.fillText('S', c.x + r + 6, c.y + 4);
  keyCap(ctx, c.x - r - 6, c.y - 12, 'A');
  keyCap(ctx, c.x + r + 6, c.y - 12, 'D');
  ctx.textAlign = 'start';
}

function lever(ctx: CanvasRenderingContext2D, o: Vec2, h: number, v: number, gear: string, rpm: number, autoNeutral: boolean): void {
  const w = 14, cx = o.x, mid = o.y + h / 2;
  ctx.fillStyle = 'rgba(255,255,255,0.1)';
  ctx.fillRect(cx - w / 2, o.y, w, h);
  ctx.fillStyle = 'rgba(6,214,160,0.35)';
  ctx.fillRect(cx - w / 2, o.y, w, h / 2 - 6);
  ctx.fillStyle = 'rgba(239,71,111,0.35)';
  ctx.fillRect(cx - w / 2, mid + 6, w, h / 2 - 6);
  ctx.fillStyle = DIM;
  ctx.fillRect(cx - w, mid - 1, w * 2, 2); // neutral detent
  const ky = mid - (v * h) / 2;
  ctx.fillStyle = ACCENT;
  ctx.fillRect(cx - w, ky - 4, w * 2, 8);
  ctx.font = '10px ui-monospace, monospace';
  ctx.textAlign = 'center';
  ctx.fillStyle = DIM;
  ctx.fillText('AHEAD', cx, o.y - 4);
  ctx.fillText('ASTERN', cx, o.y + h + 12);
  const gearCol = gear === 'ahead' ? '#06d6a0' : gear === 'astern' ? '#ef476f' : TEXT;
  // Propulsion treats |lever| <= 0.05 as neutral (LEVER_DEADBAND).
  const wanted = v > 0.05 ? 'ahead' : v < -0.05 ? 'astern' : 'neutral';
  ctx.fillStyle = gearCol;
  ctx.font = 'bold 11px ui-monospace, monospace';
  ctx.fillText(gear === 'neutral' ? 'N' : gear === 'ahead' ? 'F' : 'R', cx - 26, mid + 4);
  if (wanted !== gear) {
    ctx.fillStyle = ACCENT;
    ctx.font = '9px ui-monospace, monospace';
    ctx.fillText('…', cx - 26, mid + 14);
  }
  ctx.fillStyle = TEXT;
  ctx.font = '10px ui-monospace, monospace';
  ctx.fillText(`${rpm.toFixed(0)}`, cx - 26, o.y + 10);
  ctx.fillStyle = DIM;
  ctx.fillText('rpm', cx - 26, o.y + 21);
  keyCap(ctx, cx + 22, o.y + 8, 'W');
  keyCap(ctx, cx + 22, mid, 'Spc');
  keyCap(ctx, cx + 22, o.y + h - 8, 'S');
  ctx.textAlign = 'center';
  ctx.fillStyle = autoNeutral ? '#06d6a0' : DIM;
  ctx.font = '9px ui-monospace, monospace';
  ctx.fillText('auto-N', cx - 26, o.y + h - 10);
  ctx.fillText(`${autoNeutral ? 'ON' : 'off'} (T)`, cx - 26, o.y + h);
  ctx.textAlign = 'start';
}
