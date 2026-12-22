// Mouse/pointer camera control: wheel zoom about the cursor, drag to pan
// (switches to free mode), two-finger pinch zoom. Owner: render-ui stream.

import type { Camera } from '../render/camera';

export function attachCameraControls(canvas: HTMLCanvasElement, cam: Camera): void {
  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      const r = canvas.getBoundingClientRect();
      cam.zoomBy(Math.exp(-e.deltaY * 0.0015), { x: e.clientX - r.left, y: e.clientY - r.top });
    },
    { passive: false },
  );

  const pts = new Map<number, { x: number; y: number }>();
  let pinch = 0;
  canvas.addEventListener('pointerdown', (e) => {
    try { canvas.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pts.size === 2) pinch = spread(pts);
  });
  canvas.addEventListener('pointermove', (e) => {
    const p = pts.get(e.pointerId);
    if (!p) return;
    if (pts.size === 1) cam.panByScreen(e.clientX - p.x, e.clientY - p.y);
    p.x = e.clientX;
    p.y = e.clientY;
    if (pts.size === 2) {
      const d = spread(pts);
      if (pinch > 0 && d > 0) cam.zoomBy(d / pinch);
      pinch = d;
    }
  });
  const up = (e: PointerEvent): void => {
    pts.delete(e.pointerId);
    pinch = 0;
  };
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', up);
}

function spread(pts: Map<number, { x: number; y: number }>): number {
  const [a, b] = [...pts.values()];
  return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
}
