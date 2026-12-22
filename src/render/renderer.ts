// Canvas 2D top-down renderer: composes the layers in PLAN.md §6 order.
// Owner: render-ui stream.

import type { MapData } from '../core/types';
import type { World } from '../physics/world';
import { drawPlayerBoat, Wake } from './boatLayer';
import { Camera } from './camera';
import { drawDebugScreen, drawDebugWorld } from './debugOverlay';
import { CurrentParticles, WindRipples } from './flow';
import type { LinesView } from './linesLayer';
import { drawLinesScreen, drawLinesWorld } from './linesLayer';
import { COLORS, drawMap } from './mapLayer';
import { GroundTrack, TransitMark } from './motionCues';
import { ThrusterWash } from './thrusterWash';

export interface RenderOptions {
  debug: boolean;
  devMode: boolean;
  fendersOut: boolean;
  /** Lines mode: crew, cleats and mooring lines. */
  lines?: LinesView;
}

export class Renderer {
  readonly ctx: CanvasRenderingContext2D;
  readonly camera = new Camera();
  private wake = new Wake();
  private thrusterWash = new ThrusterWash();
  private current = new CurrentParticles();
  private wind = new WindRipples();
  readonly track = new GroundTrack();
  readonly transit = new TransitMark();
  private lastSimT = -1;
  dpr = 1;

  constructor(readonly canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D not supported');
    this.ctx = ctx;
  }

  /** Call when a new run starts. */
  reset(world: World): void {
    this.wake.reset();
    this.thrusterWash.reset();
    this.track.reset();
    this.transit.reset();
    this.lastSimT = world.t;
    this.camera.targetZoom = Math.max(3, Math.min(20, 900 / (world.cfg.loa * 10)));
    this.camera.snapTo(world.boat);
  }

  /** `realDt`: wall-clock seconds since last frame (for camera smoothing). */
  draw(world: World, map: MapData, opts: RenderOptions, realDt: number): void {
    const { canvas, ctx, camera } = this;
    const dpr = (this.dpr = window.devicePixelRatio || 1);
    const cw = canvas.clientWidth, ch = canvas.clientHeight;
    if (canvas.width !== Math.round(cw * dpr) || canvas.height !== Math.round(ch * dpr)) {
      canvas.width = Math.round(cw * dpr);
      canvas.height = Math.round(ch * dpr);
    }
    camera.setViewport(cw, ch);
    camera.update(world.boat, realDt);

    // Sim time elapsed since last frame (0 while paused).
    const simDt = this.lastSimT < 0 ? 0 : Math.max(0, Math.min(0.5, world.t - this.lastSimT));
    this.lastSimT = world.t;
    const { env, t } = world;
    this.wake.update(world.boat, world.cfg, env, t, simDt);
    this.thrusterWash.update(world.boat, world.cfg, env, t, simDt);
    this.current.update(env, camera, t, simDt);
    this.wind.update(env, camera, t, simDt);
    this.track.update(world.boat, world.cfg, simDt);
    this.transit.update(world.boat, world.cfg, simDt);

    // Water and gust tint (screen space).
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = COLORS.water;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    this.wind.drawTint(ctx, dpr);

    // World space.
    camera.apply(ctx, dpr);
    const px = 1 / camera.zoom; // metres per css px
    this.wind.draw(ctx, env, t, px, camera.visibleBounds(50));
    this.current.draw(ctx, env, t, px);
    this.wake.draw(ctx);
    drawMap(ctx, map, { t: performance.now() / 1000, px });
    this.track.draw(ctx, px);
    this.thrusterWash.draw(ctx);
    drawPlayerBoat(ctx, world.boat, world.cfg, px, opts.fendersOut);
    if (opts.lines) drawLinesWorld(ctx, world.boat, opts.lines, px);
    this.transit.draw(ctx, world.boat, world.cfg, px);
    const labels = opts.debug ? drawDebugWorld(ctx, world, px, opts.devMode) : [];

    // Screen space overlays.
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (opts.lines) drawLinesScreen(ctx, camera, world.boat, opts.lines);
    this.transit.drawLabel(ctx, camera, world.boat, world.cfg);
    if (opts.debug) drawDebugScreen(ctx, world, camera, labels, opts.devMode);
    this.drawScaleBar();
  }

  private drawScaleBar(): void {
    const { ctx, camera } = this;
    const targetPx = 100;
    const m = targetPx / camera.zoom;
    const nice = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000].find((v) => v >= m * 0.6) ?? 1000;
    const w = nice * camera.zoom;
    const x = 16, y = 30;
    ctx.strokeStyle = 'rgba(255,255,255,0.8)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x, y - 5);
    ctx.lineTo(x, y);
    ctx.lineTo(x + w, y);
    ctx.lineTo(x + w, y - 5);
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.font = '11px ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillText(`${nice} m · ${camera.mode === 'free' ? 'free' : camera.mode === 'heading' ? 'head-up' : 'north-up'}`, x + w / 2, y - 6);
    ctx.textAlign = 'start';
  }
}
