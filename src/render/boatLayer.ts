// Player boat (hull, deck, fenders) and wake trail. Owner: render-ui stream.

import type { Vec2 } from '../core/math';
import { bodyToWorld, len } from '../core/math';
import type { BoatConfig, BoatState, Environment } from '../core/types';
import { tracePoly } from './mapLayer';

const toWorld = (s: BoatState, v: Vec2): Vec2 => {
  const w = bodyToWorld(v, s.heading);
  return { x: s.pos.x + w.x, y: s.pos.y + w.y };
};

export function drawPlayerBoat(ctx: CanvasRenderingContext2D, s: BoatState, cfg: BoatConfig, px: number, fendersOut: boolean): void {
  const hull = cfg.outline.map((v) => toWorld(s, v));

  // Shadow / waterline darkening.
  ctx.save();
  ctx.translate(0.25, -0.25);
  tracePoly(ctx, hull);
  ctx.fillStyle = 'rgba(0,0,0,0.25)';
  ctx.fill();
  ctx.restore();

  tracePoly(ctx, hull);
  ctx.fillStyle = '#f4f1ea';
  ctx.fill();
  ctx.strokeStyle = '#1d2a33';
  ctx.lineWidth = Math.max(0.05, 1.2 * px);
  ctx.stroke();

  // Deck details in the body frame.
  ctx.save();
  ctx.translate(s.pos.x, s.pos.y);
  ctx.rotate(s.heading);
  const L = cfg.loa, B = cfg.beam;
  ctx.fillStyle = '#c9c1ad'; // teak-ish cockpit
  ctx.fillRect(-L * 0.42, -B * 0.22, L * 0.2, B * 0.44);
  ctx.fillStyle = '#e2ddd0'; // coachroof
  ctx.fillRect(-L * 0.2, -B * 0.25, L * 0.32, B * 0.5);
  ctx.strokeStyle = 'rgba(0,0,0,0.25)';
  ctx.lineWidth = px;
  ctx.strokeRect(-L * 0.2, -B * 0.25, L * 0.32, B * 0.5);
  // Mast.
  ctx.fillStyle = '#222';
  ctx.beginPath();
  ctx.arc(L * 0.08, 0, Math.max(0.08, L * 0.012), 0, Math.PI * 2);
  ctx.fill();
  // Wheel position marker and bow arrow (helps orientation when zoomed out).
  ctx.strokeStyle = '#1d2a33';
  ctx.lineWidth = Math.max(0.04, px);
  ctx.beginPath();
  ctx.moveTo(-L * 0.34, -B * 0.12);
  ctx.lineTo(-L * 0.34, B * 0.12);
  ctx.stroke();
  ctx.restore();

  if (fendersOut) {
    ctx.fillStyle = '#2a63c9';
    ctx.strokeStyle = '#0d2b5c';
    ctx.lineWidth = px;
    for (const f of cfg.fenders) {
      const p = toWorld(s, f);
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(s.heading);
      ctx.beginPath();
      ctx.ellipse(0, 0, 0.35, 0.13, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  }
}

interface WakePoint { p: Vec2; age: number; spread: number; strength: number }

/** Wake trail: points shed at the stern that drift with the current and fade. */
export class Wake {
  private pts: WakePoint[] = [];
  private shedTimer = 0;
  private readonly life = 45;

  reset(): void {
    this.pts = [];
  }

  update(s: BoatState, cfg: BoatConfig, env: Environment, t: number, dt: number): void {
    if (dt <= 0) return;
    for (const w of this.pts) {
      const c = env.currentAt(w.p, t);
      w.p.x += c.x * dt;
      w.p.y += c.y * dt;
      w.age += dt;
      w.spread += dt * 0.25;
    }
    while (this.pts.length && this.pts[0]!.age > this.life) this.pts.shift();
    this.shedTimer += dt;
    if (this.shedTimer >= 0.2) {
      this.shedTimer = 0;
      const cur = env.currentAt(s.pos, t);
      const vg = bodyToWorld({ x: s.u, y: s.v }, s.heading);
      const stw = len({ x: vg.x - cur.x, y: vg.y - cur.y });
      const wash = Math.abs(s.act.propWashSpeed);
      const strength = Math.min(1, stw / 3 + wash / 6);
      if (strength > 0.03) {
        this.pts.push({ p: toWorld(s, { x: -cfg.loa * 0.48, y: 0 }), age: 0, spread: cfg.beam * 0.3, strength });
      } else if (this.pts.length) {
        // Break the trail when stopped so segments don't join across gaps.
        const last = this.pts[this.pts.length - 1]!;
        if (last.strength > 0) this.pts.push({ p: { ...last.p }, age: last.age, spread: last.spread, strength: 0 });
      }
    }
  }

  draw(ctx: CanvasRenderingContext2D): void {
    for (let i = 1; i < this.pts.length; i++) {
      const a = this.pts[i - 1]!, b = this.pts[i]!;
      if (a.strength === 0 || b.strength === 0) continue;
      const fade = (1 - b.age / this.life) * b.strength;
      if (fade <= 0.01) continue;
      ctx.strokeStyle = `rgba(235,248,255,${0.45 * fade})`;
      ctx.lineWidth = b.spread;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(a.p.x, a.p.y);
      ctx.lineTo(b.p.x, b.p.y);
      ctx.stroke();
    }
    ctx.lineCap = 'butt';
  }
}
