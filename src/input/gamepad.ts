// Gamepad API → Controls. Owner: render-ui stream.
// Left stick X: wheel (absolute while deflected). Right stick Y: lever rate
// (with the neutral detent). D-pad up/down also step the lever.
// LB/RB: bow thruster, LT/RT: stern thruster. A: neutral.
// "Standard" mapping: axes 0/1 left stick, 2/3 right stick; buttons 0 A,
// 4 LB, 5 RB, 6 LT, 7 RT, 12 up, 13 down.

import { approach, clamp } from '../core/math';
import type { Controls } from '../core/types';
import type { InputSource } from './input';
import { LeverDetent } from './keyboard';

const DEAD = 0.15;
const dz = (v: number): number => (Math.abs(v) < DEAD ? 0 : (v - Math.sign(v) * DEAD) / (1 - DEAD));

export class GamepadInput implements InputSource {
  private detent = new LeverDetent();
  connected = false;
  /** Shared with keyboard: return wheel to centre when the stick is released. */
  autoCentre = (): boolean => false;
  leverRate = 0.8;

  constructor(target: Window = window) {
    target.addEventListener('gamepadconnected', () => (this.connected = true));
    target.addEventListener('gamepaddisconnected', () => (this.connected = this.pad() !== null));
  }

  private pad(): Gamepad | null {
    if (typeof navigator === 'undefined' || !navigator.getGamepads) return null;
    for (const g of navigator.getGamepads()) if (g && g.connected) return g;
    return null;
  }

  apply(c: Controls, dt: number): void {
    if (!this.connected) return;
    const g = this.pad();
    if (!g) return;
    const btn = (i: number): number => g.buttons[i]?.value ?? 0;
    const lx = dz(g.axes[0] ?? 0);
    const ry = dz(g.axes[3] ?? 0);

    // Stick right (+x) = starboard = negative wheel.
    if (lx !== 0) c.wheel = clamp(-lx, -1, 1);
    else if (this.autoCentre()) c.wheel = approach(c.wheel, 0, 1.8 * dt);

    const push = -ry + btn(12) - btn(13);
    if (btn(0) > 0.5) c.lever = 0;
    else if (push !== 0) c.lever = this.detent.step(c.lever, Math.sign(push), this.leverRate * Math.abs(push), dt);
    else this.detent.step(c.lever, 0, 0, dt);

    c.bowThruster += btn(4) - btn(5);
    c.sternThruster += btn(6) - btn(7);
  }
}
