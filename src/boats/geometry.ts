// Helpers that generate hull outline and strips from main dimensions.
// Owner: physics-core stream.

import type { Vec2 } from '../core/math';
import type { HullStrip } from '../core/types';

/** Simple yacht planform: pointed bow, transom stern. Body frame, CCW, midships at origin. */
export function yachtOutline(loa: number, beam: number, n = 12): Vec2[] {
  const half = loa / 2;
  const transom = beam * 0.38;
  const pts: Vec2[] = [];
  // Starboard side (y < 0) from stern to bow, then port back.
  for (let i = 0; i <= n; i++) {
    const s = i / n; // 0 = stern, 1 = bow
    const x = -half + s * loa;
    const maxAt = 0.42;
    const w =
      s < maxAt
        ? transom + (beam / 2 - transom) * Math.sin((s / maxAt) * (Math.PI / 2))
        : (beam / 2) * Math.cos(((s - maxAt) / (1 - maxAt)) * (Math.PI / 2)) ** 0.9;
    pts.push({ x, y: -w });
  }
  for (let i = n - 1; i >= 0; i--) pts.push({ x: pts[i]!.x, y: -pts[i]!.y });
  return pts;
}

/**
 * Strips along the waterline with a draft profile: shallow canoe body,
 * deep at the keel, medium at the rudder, shallow forefoot.
 */
export function yachtStrips(
  lwl: number,
  canoeDraft: number,
  keel: { x: number; chord: number; draft: number },
  rudder: { x: number; chord: number; draft: number },
  count = 20,
): HullStrip[] {
  const dx = lwl / count;
  const strips: HullStrip[] = [];
  for (let i = 0; i < count; i++) {
    const x = -lwl / 2 + (i + 0.5) * dx;
    const s = (x + lwl / 2) / lwl; // 0 stern .. 1 bow
    let draft = canoeDraft * Math.sin(Math.PI * Math.min(1, Math.max(0, s * 0.95 + 0.04))) ** 0.6;
    if (Math.abs(x - keel.x) < keel.chord / 2) draft = Math.max(draft, keel.draft);
    if (Math.abs(x - rudder.x) < rudder.chord / 2) draft = Math.max(draft, rudder.draft);
    strips.push({ x, dx, draft });
  }
  return strips;
}
