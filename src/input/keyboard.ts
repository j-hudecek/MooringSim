// Keyboard → Controls. Owner: render-ui stream.
// W/S lever with a detent through neutral (optional auto-neutral: the lever
// springs back when released, for short kicks), A/D wheel with optional auto-centre,
// Space neutral, Q/E bow thruster, Z/C stern thruster.

import { approach, clamp } from '../core/math';
import type { Controls } from '../core/types';
import type { InputSource } from './input';

/** Ignore keys typed into form fields (menu). */
export const isTypingTarget = (e: Event): boolean => {
  const el = e.target as HTMLElement | null;
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'SELECT' || el.tagName === 'TEXTAREA');
};

/**
 * Lever stepping with a detent at neutral: moving through 0 stops there until
 * the key is released and pressed again, or held for `detentHold` seconds.
 */
export class LeverDetent {
  private heldAtNeutral = 0;
  private blocked = false;
  readonly detentHold = 0.45;

  /** `dir` = +1/-1 while a key/stick pushes, 0 when released. Returns the new lever. */
  step(lever: number, dir: number, rate: number, dt: number): number {
    if (dir === 0) {
      this.blocked = false;
      this.heldAtNeutral = 0;
      return lever;
    }
    if (this.blocked) {
      this.heldAtNeutral += dt;
      if (this.heldAtNeutral < this.detentHold) return 0;
      this.blocked = false;
    }
    const next = clamp(lever + dir * rate * dt, -1, 1);
    // Crossing (or arriving at) neutral from the other side engages the detent.
    if ((lever < 0 && next >= 0) || (lever > 0 && next <= 0)) {
      this.blocked = true;
      this.heldAtNeutral = 0;
      return 0;
    }
    return next;
  }
}

const STEER_KEYS: Record<string, number> = { KeyA: 1, ArrowLeft: 1, KeyD: -1, ArrowRight: -1 };
const LEVER_KEYS: Record<string, number> = { KeyW: 1, ArrowUp: 1, KeyS: -1, ArrowDown: -1 };

export class KeyboardInput implements InputSource {
  private keys = new Set<string>();
  private detent = new LeverDetent();
  /** Fresh (non-repeat) presses not yet applied: each nudges by a fixed step, so taps work. */
  private taps: { steer: number; lever: number }[] = [];
  autoCentre = false;
  /** Lever springs back to neutral when W/S are released (T): for short, gentle kicks. */
  autoNeutral = false;
  /** Lever return rate in auto-neutral (full ahead to neutral in 0.5 s). */
  neutralRate = 2;
  /** Wheel rate (full lock per ~0.8 s of key hold). */
  wheelRate = 1.2;
  leverRate = 0.6;
  /** Minimum movement per key press. */
  tapStep = 0.05;

  constructor(target: Window = window) {
    target.addEventListener('keydown', (e) => {
      if (isTypingTarget(e)) return;
      if (!e.repeat && !this.keys.has(e.code)) {
        const steer = STEER_KEYS[e.code] ?? 0, lever = LEVER_KEYS[e.code] ?? 0;
        if (steer || lever) this.taps.push({ steer, lever });
      }
      this.keys.add(e.code);
      if (e.code === 'Space' || e.code === 'Tab' || e.code.startsWith('Arrow')) e.preventDefault();
    });
    target.addEventListener('keyup', (e) => this.keys.delete(e.code));
    target.addEventListener('blur', () => this.keys.clear());
  }

  apply(c: Controls, dt: number): void {
    const k = this.keys;
    for (const t of this.taps) {
      if (t.steer) c.wheel = clamp(c.wheel + t.steer * this.tapStep, -1, 1);
      // A tap is a press followed by a release: the detent stops it at neutral.
      if (t.lever && !this.autoNeutral) c.lever = this.detent.step(c.lever, t.lever, 1, this.tapStep);
    }
    const tapped = this.taps.length > 0;
    this.taps = [];

    const held = (m: Record<string, number>): number => {
      let s = 0;
      for (const code in m) if (k.has(code)) s += m[code]!;
      return Math.sign(s);
    };
    const steer = held(STEER_KEYS);
    if (steer !== 0) c.wheel = clamp(c.wheel + steer * this.wheelRate * dt, -1, 1);
    else if (this.autoCentre && !tapped) c.wheel = approach(c.wheel, 0, this.wheelRate * 1.5 * dt);

    const push = held(LEVER_KEYS);
    if (k.has('Space')) c.lever = 0;
    else if (this.autoNeutral && push === 0) c.lever = approach(c.lever, 0, this.neutralRate * dt);
    else c.lever = this.detent.step(c.lever, push, this.leverRate, dt);

    c.bowThruster += (k.has('KeyQ') ? 1 : 0) - (k.has('KeyE') ? 1 : 0);
    c.sternThruster += (k.has('KeyZ') ? 1 : 0) - (k.has('KeyC') ? 1 : 0);
  }
}
