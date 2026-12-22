// Thruster wash: water jets out of the tunnel on the side opposite to the push,
// spreads, slows, drifts with the current and fades. Purely visual.

import type { Vec2 } from '../core/math';
import { bodyToWorld } from '../core/math';
import type { BoatConfig, BoatState, Environment, ThrusterConfig } from '../core/types';

interface Puff {
  p: Vec2;
  v: Vec2;
  age: number;
  life: number;
  size: number;
  strength: number;
}

const MAX_PUFFS = 600;
/** Jet exit speed at full thrust, m/s (tunnel thrusters run ~4–7 m/s). */
const JET_SPEED = 5;
/** Jet speed decay time, s. */
const DRAG_TAU = 0.8;

/** Half-beam of the hull outline at body x (m). */
export function halfBeamAt(outline: Vec2[], x: number): number {
  let best = 0;
  for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) {
    const a = outline[j]!, b = outline[i]!;
    if ((a.x - x) * (b.x - x) > 0 || a.x === b.x) continue;
    const t = (x - a.x) / (b.x - a.x);
    best = Math.max(best, Math.abs(a.y + t * (b.y - a.y)));
  }
  return best;
}

export class ThrusterWash {
  private puffs: Puff[] = [];
  private carry = new Map<string, number>();

  reset(): void {
    this.puffs = [];
    this.carry.clear();
  }

  update(s: BoatState, cfg: BoatConfig, env: Environment, t: number, dt: number): void {
    if (dt <= 0) return;
    for (const f of this.puffs) {
      const c = env.currentAt(f.p, t);
      const k = Math.exp(-dt / DRAG_TAU);
      // Jet velocity relaxes toward the current.
      f.v.x = c.x + (f.v.x - c.x) * k;
      f.v.y = c.y + (f.v.y - c.y) * k;
      f.p.x += f.v.x * dt;
      f.p.y += f.v.y * dt;
      f.age += dt;
      f.size += dt * 0.9;
    }
    this.puffs = this.puffs.filter((f) => f.age < f.life);

    this.emit('bow', cfg.bowThruster, s.act.bowThrust, s, cfg, dt);
    this.emit('stern', cfg.sternThruster, s.act.sternThrust, s, cfg, dt);
  }

  private emit(key: string, tc: ThrusterConfig | undefined, output: number, s: BoatState, cfg: BoatConfig, dt: number): void {
    if (!tc || Math.abs(output) < 0.03) {
      this.carry.set(key, 0);
      return;
    }
    // Positive output pushes the bow (or stern) to port, so the jet leaves to starboard.
    const side = output > 0 ? -1 : 1;
    const mag = Math.abs(output);
    const rate = 40 * mag; // puffs per second
    let n = (this.carry.get(key) ?? 0) + rate * dt;
    const hb = halfBeamAt(cfg.outline, tc.x);
    const exitBody = { x: tc.x, y: side * hb };
    const exit = bodyToWorld(exitBody, s.heading);
    const out = bodyToWorld({ x: 0, y: side }, s.heading);
    const along = bodyToWorld({ x: 1, y: 0 }, s.heading);
    const boatV = bodyToWorld({ x: s.u - s.r * exitBody.y, y: s.v + s.r * exitBody.x }, s.heading);
    // Deterministic jitter from time-free hashing keeps the renderer free of Math.random churn.
    while (n >= 1 && this.puffs.length < MAX_PUFFS) {
      n -= 1;
      const j = Math.sin(this.puffs.length * 12.9898 + s.pos.x * 78.233) * 43758.5453;
      const r = j - Math.floor(j) - 0.5; // -0.5..0.5
      const speed = JET_SPEED * Math.sqrt(mag) * (0.8 + 0.4 * Math.abs(r));
      const spread = r * 0.5; // ±0.25 rad cone
      const dir = { x: out.x + along.x * spread, y: out.y + along.y * spread };
      this.puffs.push({
        p: { x: s.pos.x + exit.x + dir.x * 0.1, y: s.pos.y + exit.y + dir.y * 0.1 },
        v: { x: boatV.x + dir.x * speed, y: boatV.y + dir.y * speed },
        age: 0,
        life: 1.6 + mag,
        size: 0.15 + cfg.beam * 0.03,
        strength: mag,
      });
    }
    this.carry.set(key, n);
  }

  draw(ctx: CanvasRenderingContext2D): void {
    for (const f of this.puffs) {
      const fade = (1 - f.age / f.life) * (0.35 + 0.4 * f.strength);
      if (fade <= 0.01) continue;
      ctx.fillStyle = `rgba(230,246,255,${(0.55 * fade).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(f.p.x, f.p.y, f.size, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}
