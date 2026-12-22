// Small 2D vector helpers. World frame: x east, y north, heading ψ measured
// counter-clockwise from +x (radians). Body frame: +x forward (bow), +y to port.

export interface Vec2 {
  x: number;
  y: number;
}

export const vec = (x = 0, y = 0): Vec2 => ({ x, y });
export const add = (a: Vec2, b: Vec2): Vec2 => ({ x: a.x + b.x, y: a.y + b.y });
export const sub = (a: Vec2, b: Vec2): Vec2 => ({ x: a.x - b.x, y: a.y - b.y });
export const scale = (a: Vec2, s: number): Vec2 => ({ x: a.x * s, y: a.y * s });
export const dot = (a: Vec2, b: Vec2): number => a.x * b.x + a.y * b.y;
export const cross = (a: Vec2, b: Vec2): number => a.x * b.y - a.y * b.x;
export const len = (a: Vec2): number => Math.hypot(a.x, a.y);

/** Rotate a vector by angle (radians, CCW). */
export const rotate = (a: Vec2, angle: number): Vec2 => {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return { x: a.x * c - a.y * s, y: a.x * s + a.y * c };
};

/** Body-frame vector -> world frame, given heading ψ. */
export const bodyToWorld = (b: Vec2, heading: number): Vec2 => rotate(b, heading);
/** World-frame vector -> body frame, given heading ψ. */
export const worldToBody = (w: Vec2, heading: number): Vec2 => rotate(w, -heading);

export const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/** Wrap angle to (-π, π]. */
export const wrapAngle = (a: number): number => {
  const t = (a + Math.PI) % (2 * Math.PI);
  return (t < 0 ? t + 2 * Math.PI : t) - Math.PI;
};

/** Move `current` toward `target` by at most `maxStep`. */
export const approach = (current: number, target: number, maxStep: number): number =>
  current + clamp(target - current, -maxStep, maxStep);

export const DEG = Math.PI / 180;
export const KNOT = 0.514444; // m/s
export const RHO_WATER = 1025; // kg/m³ (sea); rivers ~1000
export const RHO_AIR = 1.225; // kg/m³
