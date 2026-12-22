// Mouse/pointer camera control: wheel zoom about the cursor, drag to pan
// (switches to free mode), two-finger pinch zoom. A press that doesn't move
// more than a few pixels is a click (crew/line handling, transit marks).
// Owner: render-ui stream.

import type { Vec2 } from '../core/math';
import type { Camera } from '../render/camera';

export interface PointerHandlers {
  /** Left click (or tap) at a screen point, css px relative to the canvas. */
  click?: (screen: Vec2, e: PointerEvent) => void;
  /** Right click. */
  rightClick?: (screen: Vec2, e: MouseEvent) => void;
}

/** Movement (css px) after which a press becomes a pan drag. */
const DRAG_THRESHOLD = 5;

export function attachCameraControls(canvas: HTMLCanvasElement, cam: Camera, handlers: PointerHandlers = {}): void {
  const local = (e: MouseEvent): Vec2 => {
    const r = canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      cam.zoomBy(Math.exp(-e.deltaY * 0.0015), local(e));
    },
    { passive: false },
  );
  canvas.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    handlers.rightClick?.(local(e), e);
  });

  const pts = new Map<number, { x: number; y: number; x0: number; y0: number; dragging: boolean }>();
  let pinch = 0;
  canvas.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    try { canvas.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, dragging: false });
    if (pts.size === 2) pinch = spread(pts);
  });
  canvas.addEventListener('pointermove', (e) => {
    const p = pts.get(e.pointerId);
    if (!p) return;
    if (!p.dragging && Math.hypot(e.clientX - p.x0, e.clientY - p.y0) > DRAG_THRESHOLD) p.dragging = true;
    if (pts.size === 1 && p.dragging) cam.panByScreen(e.clientX - p.x, e.clientY - p.y);
    p.x = e.clientX;
    p.y = e.clientY;
    if (pts.size === 2) {
      for (const q of pts.values()) q.dragging = true;
      const d = spread(pts);
      if (pinch > 0 && d > 0) cam.zoomBy(d / pinch);
      pinch = d;
    }
  });
  const up = (e: PointerEvent): void => {
    const p = pts.get(e.pointerId);
    pts.delete(e.pointerId);
    pinch = 0;
    if (p && !p.dragging && e.type === 'pointerup' && pts.size === 0) handlers.click?.(local(e), e);
  };
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', up);
}

function spread(pts: Map<number, { x: number; y: number }>): number {
  const [a, b] = [...pts.values()];
  return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
}
