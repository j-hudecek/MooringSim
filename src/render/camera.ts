// 2D camera: follow-boat (north-up / heading-up) or free pan, smooth zoom.
// Owner: render-ui stream. World frame: x east, y north. Screen: css px, y down.

import type { Vec2 } from '../core/math';
import { wrapAngle } from '../core/math';

export type CameraMode = 'north' | 'heading' | 'free';

type FollowMode = Exclude<CameraMode, 'free'>;
const MODE_KEY = 'sailsim.cameraMode';

/** Head-up unless the player picked north-up last time. */
function savedFollowMode(): FollowMode {
  try {
    return globalThis.localStorage?.getItem(MODE_KEY) === 'north' ? 'north' : 'heading';
  } catch {
    return 'heading';
  }
}

export class Camera {
  /** The follow mode to return to from free mode; remembered between runs and visits. */
  followMode: FollowMode = savedFollowMode();
  mode: CameraMode = this.followMode;
  center: Vec2 = { x: 0, y: 0 };
  /** Display rotation θ (rad): world is rotated by −θ on screen. */
  rot = 0;
  /** Pixels per metre (css px). */
  zoom = 8;
  targetZoom = 8;
  readonly minZoom = 0.5;
  readonly maxZoom = 80;
  /** Viewport in css px. */
  width = 1;
  height = 1;
  /** Keeps a world point under a screen point while zooming (free mode). */
  private anchor: { screen: Vec2; world: Vec2 } | null = null;

  setViewport(w: number, h: number): void {
    this.width = Math.max(1, w);
    this.height = Math.max(1, h);
  }

  /** Cycle north-up → heading-up → north-up; from free mode, return to follow. */
  cycleMode(): void {
    if (this.mode === 'free') this.mode = this.followMode;
    else {
      this.mode = this.followMode = this.mode === 'north' ? 'heading' : 'north';
      try { globalThis.localStorage?.setItem(MODE_KEY, this.followMode); } catch { /* private mode */ }
    }
  }

  zoomBy(factor: number, screenPt?: Vec2): void {
    this.targetZoom = Math.min(this.maxZoom, Math.max(this.minZoom, this.targetZoom * factor));
    this.anchor = screenPt && this.mode === 'free' ? { screen: screenPt, world: this.screenToWorld(screenPt) } : null;
  }

  /** Drag by a screen-space delta (css px). Switches to free mode. */
  panByScreen(dx: number, dy: number): void {
    if (this.mode !== 'free') this.mode = 'free';
    this.anchor = null;
    const c = Math.cos(this.rot), s = Math.sin(this.rot);
    const xr = -dx / this.zoom, yr = dy / this.zoom;
    this.center = { x: this.center.x + c * xr - s * yr, y: this.center.y + s * xr + c * yr };
  }

  /** Advance smoothing. `dt` in real seconds. */
  update(target: { pos: Vec2; heading: number }, dt: number): void {
    const kz = 1 - Math.exp(-dt * 10);
    this.zoom *= Math.pow(this.targetZoom / this.zoom, kz);
    if (this.mode !== 'free') {
      const kc = 1 - Math.exp(-dt * 12);
      this.center = {
        x: this.center.x + (target.pos.x - this.center.x) * kc,
        y: this.center.y + (target.pos.y - this.center.y) * kc,
      };
      const goal = this.mode === 'heading' ? target.heading - Math.PI / 2 : 0;
      this.rot = wrapAngle(this.rot + wrapAngle(goal - this.rot) * (1 - Math.exp(-dt * 4)));
    } else if (this.anchor) {
      // Shift centre so the anchored world point stays under the cursor.
      const now = this.screenToWorld(this.anchor.screen);
      this.center = { x: this.center.x + this.anchor.world.x - now.x, y: this.center.y + this.anchor.world.y - now.y };
      if (Math.abs(this.zoom / this.targetZoom - 1) < 1e-3) this.anchor = null;
    }
  }

  /** Snap immediately (e.g. on a new run). */
  snapTo(target: { pos: Vec2; heading: number }): void {
    if (this.mode === 'free') this.mode = this.followMode;
    this.center = { ...target.pos };
    this.rot = this.mode === 'heading' ? target.heading - Math.PI / 2 : 0;
    this.zoom = this.targetZoom;
  }

  /** Canvas transform world → device px. */
  apply(ctx: CanvasRenderingContext2D, dpr: number): void {
    const z = this.zoom * dpr;
    const c = Math.cos(this.rot), s = Math.sin(this.rot);
    const a = z * c, b = z * s, cc = z * s, d = -z * c;
    const cx = this.center.x, cy = this.center.y;
    ctx.setTransform(a, b, cc, d, (this.width * dpr) / 2 - (a * cx + cc * cy), (this.height * dpr) / 2 - (b * cx + d * cy));
  }

  worldToScreen(p: Vec2): Vec2 {
    const dx = p.x - this.center.x, dy = p.y - this.center.y;
    const c = Math.cos(this.rot), s = Math.sin(this.rot);
    return { x: this.width / 2 + this.zoom * (c * dx + s * dy), y: this.height / 2 - this.zoom * (-s * dx + c * dy) };
  }

  screenToWorld(p: Vec2): Vec2 {
    const xr = (p.x - this.width / 2) / this.zoom, yr = -(p.y - this.height / 2) / this.zoom;
    const c = Math.cos(this.rot), s = Math.sin(this.rot);
    return { x: this.center.x + c * xr - s * yr, y: this.center.y + s * xr + c * yr };
  }

  /** Rotate a world-frame direction into screen orientation (angle, rad, screen y down). */
  screenAngle(worldAngle: number): number {
    return -(worldAngle - this.rot);
  }

  /** World-space axis-aligned bounds of the visible area (with margin, m). */
  visibleBounds(margin = 0): { min: Vec2; max: Vec2 } {
    const corners = [
      this.screenToWorld({ x: 0, y: 0 }),
      this.screenToWorld({ x: this.width, y: 0 }),
      this.screenToWorld({ x: 0, y: this.height }),
      this.screenToWorld({ x: this.width, y: this.height }),
    ];
    const xs = corners.map((p) => p.x), ys = corners.map((p) => p.y);
    return {
      min: { x: Math.min(...xs) - margin, y: Math.min(...ys) - margin },
      max: { x: Math.max(...xs) + margin, y: Math.max(...ys) + margin },
    };
  }
}
