// Keyboard → Controls. Owner: render-ui stream.
// TODO(render-ui): PLAN.md §6 — lever detent through neutral, wheel
// auto-centre toggle, gamepad + touch, line-action hotkeys.

import { clamp } from '../core/math';
import type { Controls } from '../core/types';

export class KeyboardInput {
  private keys = new Set<string>();

  constructor(target: Window = window) {
    target.addEventListener('keydown', (e) => {
      this.keys.add(e.code);
      if (e.code === 'Space') e.preventDefault();
    });
    target.addEventListener('keyup', (e) => this.keys.delete(e.code));
    target.addEventListener('blur', () => this.keys.clear());
  }

  /** Mutates controls in place based on held keys. */
  apply(c: Controls, dt: number): void {
    const k = this.keys;
    const wheelRate = 1.2; // full lock per ~0.8 s of key hold
    const leverRate = 0.8;
    if (k.has('KeyA')) c.wheel = clamp(c.wheel + wheelRate * dt, -1, 1);
    if (k.has('KeyD')) c.wheel = clamp(c.wheel - wheelRate * dt, -1, 1);
    if (k.has('KeyW')) c.lever = clamp(c.lever + leverRate * dt, -1, 1);
    if (k.has('KeyS')) c.lever = clamp(c.lever - leverRate * dt, -1, 1);
    if (k.has('Space')) c.lever = 0;
    c.bowThruster = (k.has('KeyQ') ? 1 : 0) - (k.has('KeyE') ? 1 : 0);
    c.sternThruster = (k.has('KeyZ') ? 1 : 0) - (k.has('KeyC') ? 1 : 0);
  }
}
