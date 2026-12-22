// Flow visualisation: current particles (advected by env.currentAt) and wind
// ripples / gust tint (driven by env.windAt). Owner: render-ui stream.
// Visual-only randomness uses Math.random (not part of the deterministic sim).

import type { Vec2 } from '../core/math';
import type { Environment } from '../core/types';
import type { Camera } from './camera';

interface Particle { p: Vec2; age: number; life: number }

const rand = (lo: number, hi: number): number => lo + Math.random() * (hi - lo);

function spawnIn(b: { min: Vec2; max: Vec2 }): Vec2 {
  return { x: rand(b.min.x, b.max.x), y: rand(b.min.y, b.max.y) };
}

function inside(p: Vec2, b: { min: Vec2; max: Vec2 }): boolean {
  return p.x >= b.min.x && p.x <= b.max.x && p.y >= b.min.y && p.y <= b.max.y;
}

/** Particles that drift with the water. Shows set and rate (and eddies, when environment provides them). */
export class CurrentParticles {
  private ps: Particle[] = [];

  update(env: Environment, cam: Camera, t: number, dt: number): void {
    const b = cam.visibleBounds(20 / cam.zoom);
    const want = Math.min(700, Math.round((cam.width * cam.height) / 2600));
    while (this.ps.length < want) this.ps.push({ p: spawnIn(b), age: rand(0, 6), life: rand(5, 9) });
    if (this.ps.length > want) this.ps.length = want;
    for (const q of this.ps) {
      const c = env.currentAt(q.p, t);
      q.p.x += c.x * dt;
      q.p.y += c.y * dt;
      q.age += dt;
      if (q.age > q.life || !inside(q.p, b)) {
        q.p = spawnIn(b);
        q.age = 0;
        q.life = rand(5, 9);
      }
    }
  }

  draw(ctx: CanvasRenderingContext2D, env: Environment, t: number, px: number): void {
    ctx.lineCap = 'round';
    ctx.lineWidth = 1.6 * px;
    for (const q of this.ps) {
      const c = env.currentAt(q.p, t);
      const sp = Math.hypot(c.x, c.y);
      if (sp < 0.03) continue;
      const k = Math.min(1, q.age / 0.8, (q.life - q.age) / 0.8);
      const a = Math.max(0, k) * Math.min(0.75, 0.25 + sp * 0.35);
      // Streak ~1.5 s of motion, at least a few pixels.
      const L = Math.max(4 * px, sp * 1.5);
      ctx.strokeStyle = `rgba(190,235,255,${a})`;
      ctx.beginPath();
      ctx.moveTo(q.p.x, q.p.y);
      ctx.lineTo(q.p.x - (c.x / sp) * L, q.p.y - (c.y / sp) * L);
      ctx.stroke();
    }
    ctx.lineCap = 'butt';
  }
}

/** Fraction of wave crests showing whitecaps at wind speed `sp` (m/s): none below Bft 4. */
export function whitecapFraction(sp: number): number {
  return Math.max(0, Math.min(0.45, (sp - 5.5) / 14));
}

/**
 * Wind on the water: a darkening tint proportional to local wind speed (so gusts
 * read as darker patches moving downwind) plus short ripple streaks across the wind.
 */
export class WindRipples {
  private ps: Particle[] = [];
  private grid: { cols: number; rows: number; cell: number; v: Float32Array } = { cols: 0, rows: 0, cell: 40, v: new Float32Array(0) };

  update(env: Environment, cam: Camera, t: number, dt: number): void {
    const b = cam.visibleBounds(10 / cam.zoom);
    const want = Math.min(900, Math.round((cam.width * cam.height) / 1800));
    while (this.ps.length < want) this.ps.push({ p: spawnIn(b), age: rand(0, 3), life: rand(1.5, 3.5) });
    if (this.ps.length > want) this.ps.length = want;
    for (const q of this.ps) {
      const w = env.windAt(q.p, t);
      // Ripple texture creeps downwind much slower than the air.
      q.p.x += w.x * 0.15 * dt;
      q.p.y += w.y * 0.15 * dt;
      q.age += dt;
      if (q.age > q.life || !inside(q.p, b)) {
        q.p = spawnIn(b);
        q.age = 0;
        q.life = rand(1.5, 3.5);
      }
    }
    // Sample the wind speed on a coarse screen grid for the gust tint.
    const cell = this.grid.cell;
    const cols = Math.ceil(cam.width / cell) + 1, rows = Math.ceil(cam.height / cell) + 1;
    if (cols !== this.grid.cols || rows !== this.grid.rows) this.grid = { cols, rows, cell, v: new Float32Array(cols * rows) };
    for (let j = 0; j < rows; j++)
      for (let i = 0; i < cols; i++) {
        const w = env.windAt(cam.screenToWorld({ x: i * cell, y: j * cell }), t);
        this.grid.v[j * cols + i] = Math.hypot(w.x, w.y);
      }
  }

  /** Screen-space tint; call with an identity (dpr-scaled) transform. */
  drawTint(ctx: CanvasRenderingContext2D, dpr: number): void {
    const { cols, rows, cell, v } = this.grid;
    for (let j = 0; j < rows - 1; j++)
      for (let i = 0; i < cols - 1; i++) {
        const s = (v[j * cols + i]! + v[j * cols + i + 1]! + v[(j + 1) * cols + i]! + v[(j + 1) * cols + i + 1]!) / 4;
        const a = Math.min(0.32, Math.max(0, (s - 1.5) / 14) * 0.32);
        if (a < 0.005) continue;
        ctx.fillStyle = `rgba(4,22,38,${a})`;
        ctx.fillRect(i * cell * dpr, j * cell * dpr, cell * dpr + 1, cell * dpr + 1);
      }
  }

  /** World-space ripples and optional gust patches. */
  draw(ctx: CanvasRenderingContext2D, env: Environment, t: number, px: number, bounds: { min: Vec2; max: Vec2 }): void {
    for (const g of env.gustPatches?.(t, bounds) ?? []) {
      const c = g.pos, ra = g.radiusAlong, rc = g.radiusCross;
      if (!(ra > 0 && rc > 0)) continue;
      const ang = g.axis;
      const st = g.strength;
      // Gusts darken the water, lulls lighten it. Gaussian radii are 1/e, so draw to ~2r.
      const a = Math.min(0.35, Math.abs(st) * 0.5);
      const rgb = st >= 0 ? '4,22,38' : '120,170,190';
      ctx.save();
      ctx.translate(c.x, c.y);
      ctx.rotate(ang);
      ctx.scale(ra, rc);
      const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, 2);
      grad.addColorStop(0, `rgba(${rgb},${a})`);
      grad.addColorStop(0.5, `rgba(${rgb},${a * 0.37})`);
      grad.addColorStop(1, `rgba(${rgb},0)`);
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(0, 0, 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    // Ripple crests across the wind. Contrast and density grow with wind speed;
    // from Beaufort 4 (5.5 m/s, 11 kn) some crests break into white foam, more
    // as it freshens (Bft 5 ≈ many white horses, Bft 6 ≈ white everywhere).
    ctx.lineCap = 'round';
    for (let i = 0; i < this.ps.length; i++) {
      const q = this.ps[i]!;
      const w = env.windAt(q.p, t);
      const sp = Math.hypot(w.x, w.y);
      if (sp < 1) continue;
      // Stable per-particle random in [0, 1) from its lifetime.
      const r = (q.life * 9973) % 1;
      const density = Math.min(1, 0.25 + sp / 9);
      if (r > density) continue;
      const k = Math.max(0, Math.min(1, q.age / 0.5, (q.life - q.age) / 0.5));
      const ux = w.x / sp, uy = w.y / sp;
      const nx = -uy, ny = ux;
      const whitecap = r < whitecapFraction(sp) * density;
      if (whitecap) {
        // Foam streak, world-scaled, trailing downwind of the breaking crest.
        const L = Math.max(4 * px, 0.6 + (sp - 5.5) * 0.12);
        const W = Math.max(2.2 * px, 0.25 + (sp - 5.5) * 0.03);
        ctx.strokeStyle = `rgba(245,250,252,${(0.85 * k).toFixed(3)})`;
        ctx.lineWidth = W;
        ctx.beginPath();
        ctx.moveTo(q.p.x - nx * W, q.p.y - ny * W);
        ctx.lineTo(q.p.x + nx * W, q.p.y + ny * W);
        ctx.stroke();
        ctx.strokeStyle = `rgba(235,245,250,${(0.4 * k).toFixed(3)})`;
        ctx.lineWidth = W * 0.6;
        ctx.beginPath();
        ctx.moveTo(q.p.x, q.p.y);
        ctx.lineTo(q.p.x + ux * L, q.p.y + uy * L);
        ctx.stroke();
        continue;
      }
      const a = k * Math.min(0.75, 0.12 + (sp - 1) / 11);
      // Crest length grows with wind speed.
      const L = (3 + sp * 0.9) * px;
      const bend = L * 0.3;
      ctx.lineWidth = 1.4 * px;
      // Dark trough on the downwind side, light crest upwind: reads on dark water.
      for (const [off, col] of [[1.3, `rgba(2,16,28,${a.toFixed(3)})`], [0, `rgba(175,215,232,${(a * 0.55).toFixed(3)})`]] as const) {
        const ox = ux * off * px, oy = uy * off * px;
        ctx.strokeStyle = col;
        ctx.beginPath();
        ctx.moveTo(q.p.x - nx * L + ox, q.p.y - ny * L + oy);
        ctx.quadraticCurveTo(q.p.x + ux * bend + ox, q.p.y + uy * bend + oy, q.p.x + nx * L + ox, q.p.y + ny * L + oy);
        ctx.stroke();
      }
    }
    ctx.lineCap = 'butt';
  }
}
