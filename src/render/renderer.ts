// Canvas 2D top-down renderer. Owner: render-ui stream.
// TODO(render-ui): PLAN.md §6 — camera modes, current particles, gust patches,
// moored boats, fenders, lines, wake trail, debug force overlay, HUD widgets.

import { bodyToWorld } from '../core/math';
import type { Vec2 } from '../core/math';
import type { MapData, Polygon } from '../core/types';
import type { World } from '../physics/world';

export class Renderer {
  private ctx: CanvasRenderingContext2D;
  /** Pixels per metre. */
  zoom = 8;

  constructor(private canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D not supported');
    this.ctx = ctx;
  }

  draw(world: World, map: MapData): void {
    const { canvas, ctx } = this;
    const dpr = window.devicePixelRatio || 1;
    if (canvas.width !== canvas.clientWidth * dpr || canvas.height !== canvas.clientHeight * dpr) {
      canvas.width = canvas.clientWidth * dpr;
      canvas.height = canvas.clientHeight * dpr;
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#145a74';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Camera: follow boat, north-up. World y is up, canvas y is down.
    const cam = world.boat.pos;
    ctx.setTransform(this.zoom * dpr, 0, 0, -this.zoom * dpr, canvas.width / 2 - cam.x * this.zoom * dpr, canvas.height / 2 + cam.y * this.zoom * dpr);

    ctx.fillStyle = '#6b6152';
    for (const p of [...map.land, ...map.quays]) this.poly(p);
    ctx.fillStyle = '#a58b62';
    for (const p of map.pontoons) this.poly(p);

    const b = world.boat;
    const hull = world.cfg.outline.map((v) => add(b.pos, bodyToWorld(v, b.heading)));
    ctx.fillStyle = '#f4f1ea';
    ctx.strokeStyle = '#223';
    ctx.lineWidth = 0.08;
    this.poly(hull, true);
  }

  private poly(p: Polygon, stroke = false): void {
    const { ctx } = this;
    if (p.length < 3) return;
    ctx.beginPath();
    ctx.moveTo(p[0]!.x, p[0]!.y);
    for (let i = 1; i < p.length; i++) ctx.lineTo(p[i]!.x, p[i]!.y);
    ctx.closePath();
    ctx.fill();
    if (stroke) ctx.stroke();
  }
}

const add = (a: Vec2, b: Vec2): Vec2 => ({ x: a.x + b.x, y: a.y + b.y });
