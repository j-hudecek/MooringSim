// On-screen controls: touch wheel and lever, plus thruster hold-buttons
// (thruster buttons only for boats that have thrusters). Owner: render-ui stream.
// Works with mouse as well as touch (Pointer Events).

import { clamp } from '../core/math';
import type { BoatConfig, Controls } from '../core/types';
import type { InputSource } from '../input/input';

/** Wheel drag range: ±1.5 turns of the on-screen wheel = full lock. */
const WHEEL_TURN = Math.PI * 3;

export class TouchControls implements InputSource {
  readonly root: HTMLDivElement;
  private wheelEl: HTMLDivElement;
  private leverTrack: HTMLDivElement;
  private leverKnob: HTMLDivElement;
  private thrusterBox: HTMLDivElement;
  private wheel: { active: boolean; value: number; lastAng: number } = { active: false, value: 0, lastAng: 0 };
  private lever: { active: boolean; value: number } = { active: false, value: 0 };
  private bow = 0;
  private stern = 0;

  constructor(parent: HTMLElement) {
    this.root = el('div', 'touch-controls');
    this.wheelEl = el('div', 'tc-wheel');
    this.wheelEl.innerHTML = '<div class="tc-spoke"></div><div class="tc-spoke r"></div><div class="tc-hub"></div><div class="tc-mark"></div>';
    this.leverTrack = el('div', 'tc-lever');
    this.leverKnob = el('div', 'tc-knob');
    this.leverTrack.append(el('div', 'tc-detent'), this.leverKnob);
    this.thrusterBox = el('div', 'thruster-buttons');
    this.root.append(this.wheelEl, this.leverTrack);
    parent.append(this.root, this.thrusterBox);
    this.bindWheel();
    this.bindLever();
  }

  setTouchVisible(v: boolean): void {
    this.root.style.display = v ? 'flex' : 'none';
  }

  /** Rebuild thruster buttons for the current boat; hidden if it has none. */
  configure(cfg: BoatConfig): void {
    this.thrusterBox.replaceChildren();
    this.bow = this.stern = 0;
    const row = (label: string, set: (v: number) => void, keys: string): void => {
      const r = el('div', 'tb-row');
      const mk = (txt: string, v: number, title: string): HTMLButtonElement => {
        const b = document.createElement('button');
        b.textContent = txt;
        b.title = title;
        const on = (e: PointerEvent): void => { e.preventDefault(); capture(b, e.pointerId); b.classList.add('on'); set(v); };
        const off = (): void => { b.classList.remove('on'); set(0); };
        b.addEventListener('pointerdown', on);
        b.addEventListener('pointerup', off);
        b.addEventListener('pointercancel', off);
        b.addEventListener('lostpointercapture', off);
        return b;
      };
      const span = el('span', 'tb-label');
      span.textContent = label;
      r.append(mk('◀', 1, `${label} to port (${keys[0]})`), span, mk('▶', -1, `${label} to starboard (${keys[1]})`));
      this.thrusterBox.append(r);
    };
    if (cfg.bowThruster) row('BOW', (v) => (this.bow = v), 'QE');
    if (cfg.sternThruster) row('STERN', (v) => (this.stern = v), 'ZC');
    this.thrusterBox.style.display = cfg.bowThruster || cfg.sternThruster ? 'flex' : 'none';
  }

  apply(c: Controls, _dt: number): void {
    if (this.wheel.active) c.wheel = this.wheel.value;
    else this.wheel.value = c.wheel;
    if (this.lever.active) c.lever = this.lever.value;
    else this.lever.value = c.lever;
    c.bowThruster += this.bow;
    c.sternThruster += this.stern;
  }

  /** Sync visuals with the current controls (call once per frame). */
  render(c: Controls): void {
    if (this.root.style.display === 'none') return;
    this.wheelEl.style.transform = `rotate(${-c.wheel * WHEEL_TURN}rad)`;
    this.leverKnob.style.top = `${50 - c.lever * 45}%`;
  }

  private bindWheel(): void {
    const w = this.wheelEl;
    const ang = (e: PointerEvent): number => {
      const r = w.getBoundingClientRect();
      return Math.atan2(e.clientY - (r.top + r.height / 2), e.clientX - (r.left + r.width / 2));
    };
    w.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      capture(w, e.pointerId);
      this.wheel.active = true;
      this.wheel.lastAng = ang(e);
    });
    w.addEventListener('pointermove', (e) => {
      if (!this.wheel.active) return;
      const a = ang(e);
      let d = a - this.wheel.lastAng;
      if (d > Math.PI) d -= 2 * Math.PI;
      if (d < -Math.PI) d += 2 * Math.PI;
      this.wheel.lastAng = a;
      // Screen clockwise rotation (+d, y down) turns to starboard (negative wheel).
      this.wheel.value = clamp(this.wheel.value - d / WHEEL_TURN, -1, 1);
    });
    const end = (): void => { this.wheel.active = false; };
    w.addEventListener('pointerup', end);
    w.addEventListener('pointercancel', end);
  }

  private bindLever(): void {
    const t = this.leverTrack;
    const val = (e: PointerEvent): number => {
      const r = t.getBoundingClientRect();
      const v = clamp(((r.top + r.height / 2 - e.clientY) / (r.height * 0.45)), -1, 1);
      return Math.abs(v) < 0.08 ? 0 : v; // neutral detent
    };
    t.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      capture(t, e.pointerId);
      this.lever.active = true;
      this.lever.value = val(e);
    });
    t.addEventListener('pointermove', (e) => {
      if (this.lever.active) this.lever.value = val(e);
    });
    const end = (): void => { this.lever.active = false; };
    t.addEventListener('pointerup', end);
    t.addEventListener('pointercancel', end);
  }
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.className = cls;
  return e;
}

/** Pointer capture can throw for pointers the browser no longer tracks; never let it block input. */
function capture(target: Element, id: number): void {
  try {
    target.setPointerCapture(id);
  } catch {
    /* ignore */
  }
}
