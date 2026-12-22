// Transient toasts (bumps, scenario notes) and the game-over card.

import { KNOT } from '../core/math';
import type { ContactEvent } from '../physics/contact';

const kn = (ms: number): string => `${(ms / KNOT).toFixed(1)} kn`;

export function describeImpact(ev: ContactEvent): string {
  const how = ev.fendered ? 'on a fender' : 'bare hull';
  return `Hit ${ev.label} at ${kn(ev.speed)} (${how}, limit ${kn(ev.limit)})`;
}

export class Notices {
  private toasts: HTMLDivElement;
  private card: HTMLDivElement;

  constructor(parent: HTMLElement) {
    this.toasts = document.createElement('div');
    this.toasts.className = 'toasts';
    this.card = document.createElement('div');
    this.card.className = 'gameover';
    this.card.style.display = 'none';
    parent.append(this.toasts, this.card);
  }

  toast(text: string, level: 'info' | 'warn' = 'info', seconds = 4): void {
    const el = document.createElement('div');
    el.className = `toast ${level}`;
    el.textContent = text;
    this.toasts.append(el);
    setTimeout(() => el.classList.add('fade'), seconds * 1000);
    setTimeout(() => el.remove(), seconds * 1000 + 600);
  }

  get crashVisible(): boolean {
    return this.card.style.display !== 'none';
  }

  showCrash(ev: ContactEvent, onRetry: () => void, onMenu: () => void): void {
    const what = ev.kind === 'boat' ? 'You damaged another boat.' : 'You damaged your boat.';
    this.card.innerHTML = `
      <div class="gameover-card">
        <h2>Collision: run over</h2>
        <p>${what}</p>
        <p class="detail"></p>
        <div class="menu-buttons">
          <button type="button" class="secondary" data-k="menu">Menu</button>
          <button type="button" data-k="retry">Retry same run</button>
        </div>
      </div>`;
    (this.card.querySelector('.detail') as HTMLElement).textContent = describeImpact(ev);
    this.card.querySelector('[data-k="retry"]')!.addEventListener('click', () => {
      this.hideCrash();
      onRetry();
    });
    this.card.querySelector('[data-k="menu"]')!.addEventListener('click', () => {
      this.hideCrash();
      onMenu();
    });
    this.card.style.display = 'flex';
  }

  hideCrash(): void {
    this.card.style.display = 'none';
  }
}
