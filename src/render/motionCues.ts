// Motion cues that let the helm judge the boat's motion without showing the
// velocity vector:
//  - Ground track: bow and stern marks dropped every second, fixed over the
//    ground (unlike the wake, which drifts with the water). Their spacing and
//    curve show speed, set and rotation, a few seconds late, the way you would
//    read a transit.
//  - Transit mark: right-click a fixed object to keep a bearing line from the
//    bow to it, with a ghost of where that line ran a few seconds ago. If the
//    two lines coincide you're on a steady bearing (heading straight for it,
//    or about to hit it). If they open up, you're drifting past it.
// Owner: render-ui stream.

import type { Vec2 } from '../core/math';
import type { BoatConfig, BoatState, MapData } from '../core/types';
import { boatPointWorld } from '../physics/lines';
import type { Camera } from './camera';

interface Crumb { bow: Vec2; stern: Vec2; age: number }

const TRACK_INTERVAL = 1;
const TRACK_LIFE = 30;
const GHOST_DELAY = 4;

export class GroundTrack {
  private crumbs: Crumb[] = [];
  private timer = 0;
  visible = true;

  reset(): void {
    this.crumbs = [];
    this.timer = TRACK_INTERVAL;
  }

  update(s: BoatState, cfg: BoatConfig, dt: number): void {
    if (dt <= 0) return;
    for (const c of this.crumbs) c.age += dt;
    while (this.crumbs.length && this.crumbs[0]!.age > TRACK_LIFE) this.crumbs.shift();
    this.timer += dt;
    if (this.timer >= TRACK_INTERVAL) {
      this.timer = 0;
      this.crumbs.push({ bow: boatPointWorld(s, { x: cfg.loa * 0.5, y: 0 }), stern: boatPointWorld(s, { x: -cfg.loa * 0.5, y: 0 }), age: 0 });
    }
  }

  draw(ctx: CanvasRenderingContext2D, px: number): void {
    if (!this.visible) return;
    const r = Math.max(0.12, 2.2 * px);
    for (const c of this.crumbs) {
      const a = 0.75 * (1 - c.age / TRACK_LIFE);
      ctx.fillStyle = `rgba(255,236,170,${a.toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(c.bow.x, c.bow.y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = `rgba(160,220,255,${a.toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(c.stern.x, c.stern.y, r * 0.8, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

export class TransitMark {
  mark: Vec2 | null = null;
  private history: { t: number; bow: Vec2 }[] = [];
  private t = 0;

  reset(): void {
    this.mark = null;
    this.history = [];
    this.t = 0;
  }

  /** Toggle the mark at a world point: snap to a fixed feature nearby, clear if clicking the current mark. */
  toggle(p: Vec2, map: MapData, snap: number): void {
    if (this.mark && Math.hypot(p.x - this.mark.x, p.y - this.mark.y) < snap) {
      this.mark = null;
      return;
    }
    this.mark = snapToFeature(p, map, snap);
    this.history = [];
  }

  update(s: BoatState, cfg: BoatConfig, dt: number): void {
    if (dt <= 0) return;
    this.t += dt;
    this.history.push({ t: this.t, bow: boatPointWorld(s, { x: cfg.loa * 0.5, y: 0 }) });
    while (this.history.length > 2 && this.history[1]!.t < this.t - GHOST_DELAY) this.history.shift();
  }

  draw(ctx: CanvasRenderingContext2D, s: BoatState, cfg: BoatConfig, px: number): void {
    const m = this.mark;
    if (!m) return;
    const bow = boatPointWorld(s, { x: cfg.loa * 0.5, y: 0 });
    const ghost = this.history.length && this.t - this.history[0]!.t >= GHOST_DELAY * 0.9 ? this.history[0]!.bow : null;
    ctx.save();
    ctx.lineWidth = 1.3 * px;
    ctx.setLineDash([6 * px, 5 * px]);
    // Extend the lines past the mark so the angle between them is readable.
    const ext = (from: Vec2): Vec2 => {
      const dx = m.x - from.x, dy = m.y - from.y, d = Math.hypot(dx, dy) || 1;
      const k = 1 + Math.min(3, 40 / d);
      return { x: from.x + dx * k, y: from.y + dy * k };
    };
    if (ghost) {
      ctx.strokeStyle = 'rgba(255,255,255,0.28)';
      const e = ext(ghost);
      ctx.beginPath();
      ctx.moveTo(ghost.x, ghost.y);
      ctx.lineTo(e.x, e.y);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(255,209,102,0.85)';
    const e = ext(bow);
    ctx.beginPath();
    ctx.moveTo(bow.x, bow.y);
    ctx.lineTo(e.x, e.y);
    ctx.stroke();
    ctx.setLineDash([]);
    // Mark: a small cross-hair.
    const r = 6 * px;
    ctx.strokeStyle = 'rgba(255,209,102,0.95)';
    ctx.lineWidth = 2 * px;
    ctx.beginPath();
    ctx.arc(m.x, m.y, r, 0, Math.PI * 2);
    ctx.moveTo(m.x - r * 1.6, m.y);
    ctx.lineTo(m.x + r * 1.6, m.y);
    ctx.moveTo(m.x, m.y - r * 1.6);
    ctx.lineTo(m.x, m.y + r * 1.6);
    ctx.stroke();
    ctx.restore();
  }

  /** Distance label next to the mark, in screen space (css px transform). */
  drawLabel(ctx: CanvasRenderingContext2D, cam: Camera, s: BoatState, cfg: BoatConfig): void {
    const m = this.mark;
    if (!m) return;
    const bow = boatPointWorld(s, { x: cfg.loa * 0.5, y: 0 });
    const d = Math.hypot(m.x - bow.x, m.y - bow.y);
    const q = cam.worldToScreen(m);
    ctx.fillStyle = 'rgba(255,209,102,0.95)';
    ctx.font = '11px ui-monospace, monospace';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(`${d < 20 ? d.toFixed(1) : d.toFixed(0)} m`, q.x + 12, q.y - 10);
  }
}

/** Nearest bollard, pile, buoy or structure corner within `snap` m, else the point itself. */
export function snapToFeature(p: Vec2, map: MapData, snap: number): Vec2 {
  let best: Vec2 = p, bd = snap;
  const consider = (q: Vec2) => {
    const d = Math.hypot(q.x - p.x, q.y - p.y);
    if (d < bd) { bd = d; best = { ...q }; }
  };
  map.bollards.forEach(consider);
  map.piles.forEach((x) => consider(x.pos));
  (map.buoys ?? []).forEach((x) => consider(x.pos));
  for (const poly of [...map.quays, ...map.pontoons, ...map.land]) poly.forEach(consider);
  map.mooredBoats.forEach((b) => consider(b.pos));
  return best;
}
