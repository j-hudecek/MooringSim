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

/**
 * Optional gust-patch shape the environment stream may expose (feature-detected):
 * `env.gustPatches?.(t, bounds)` → { pos, axis, radiusAlong, radiusCross, strength (±) }.
 * Older/simpler shapes ({ center, radius }) are tolerated too.
 */
interface GustPatchLike {
  pos?: Vec2;
  center?: Vec2;
  axis?: Vec2 | number;
  radiusAlong?: number;
  radiusCross?: number;
  radius?: number;
  strength?: number;
}

function readGustPatches(env: Environment, t: number, bounds: { min: Vec2; max: Vec2 }): GustPatchLike[] {
  const g = (env as unknown as { gustPatches?: unknown }).gustPatches;
  let list: unknown = g;
  if (typeof g === 'function') {
    try {
      list = (g as (t: number, b: { min: Vec2; max: Vec2 }) => unknown).call(env, t, bounds);
    } catch {
      list = [];
    }
  }
  return Array.isArray(list) ? (list as GustPatchLike[]) : [];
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
    for (const g of readGustPatches(env, t, bounds)) {
      const c = g.pos ?? g.center;
      const ra = g.radiusAlong ?? g.radius, rc = g.radiusCross ?? g.radius;
      if (!c || !ra || !rc) continue;
      const ang = typeof g.axis === 'number' ? g.axis : g.axis ? Math.atan2(g.axis.y, g.axis.x) : 0;
      const st = g.strength ?? 0.5;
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
    ctx.lineWidth = 1.2 * px;
    for (const q of this.ps) {
      const w = env.windAt(q.p, t);
      const sp = Math.hypot(w.x, w.y);
      if (sp < 1) continue;
      const k = Math.max(0, Math.min(1, q.age / 0.5, (q.life - q.age) / 0.5));
      const a = k * Math.min(0.5, (sp - 1) / 20);
      // Crest across the wind: length grows with wind speed.
      const L = (3 + sp * 0.9) * px;
      const nx = -w.y / sp, ny = w.x / sp;
      ctx.strokeStyle = `rgba(6,30,48,${a})`;
      ctx.beginPath();
      ctx.moveTo(q.p.x - nx * L, q.p.y - ny * L);
      ctx.quadraticCurveTo(q.p.x + (w.x / sp) * L * 0.3, q.p.y + (w.y / sp) * L * 0.3, q.p.x + nx * L, q.p.y + ny * L);
      ctx.stroke();
    }
  }
}
