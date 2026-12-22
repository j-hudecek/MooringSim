// Transient toasts (bumps, scenario notes) and the game-over card.

import { KNOT } from '../core/math';
import type { ObjectiveStatus } from '../game/objective';
import { HOLD_SECONDS } from '../game/objective';
import type { Score } from '../game/score';
import type { ContactEvent } from '../physics/contact';

const kn = (ms: number): string => `${(ms / KNOT).toFixed(1)} kn`;

export function describeImpact(ev: ContactEvent): string {
  const how = ev.fendered ? 'on a fender' : 'bare hull';
  return `Hit ${ev.label} at ${kn(ev.speed)} (${how}, limit ${kn(ev.limit)})`;
}

export class Notices {
  private toasts: HTMLDivElement;
  private card: HTMLDivElement;
  private objective: HTMLDivElement;
  private objectiveText = '';

  constructor(parent: HTMLElement) {
    this.objective = document.createElement('div');
    this.objective.className = 'objective';
    this.objective.style.display = 'none';
    parent.append(this.objective);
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

  /** Berth checklist, shown once any part of the hull is over the target berth. */
  setObjective(st: ObjectiveStatus | null): void {
    const c = st?.check;
    if (!st || !c || st.done || !(c.insideFraction > 0 || st.held > 0)) return this.setChecklist(null);
    const deg = (r: number) => Math.round((r * 180) / Math.PI);
    const inside = c.inside ? 'hull inside berth' : `hull ${Math.round(c.insideFraction * 100)}% inside berth`;
    const heading = c.headingOk ? 'heading' : `heading off ${Math.abs(deg(c.headingError))}° (max ${deg(c.berth.headingTolerance)}°)`;
    const stopped = c.stopped ? 'stopped' : `stop: ${kn(c.sog)} over ground`;
    this.setChecklist(`Berth ${c.berth.id}`, [
      { ok: c.inside, text: inside },
      { ok: c.headingOk, text: heading },
      { ok: c.stopped, text: stopped },
    ], st.held / HOLD_SECONDS);
  }

  /** Generic objective checklist with an optional hold bar (fraction 0..1). Pass null to hide. */
  setChecklist(title: string | null, items: { ok: boolean; text: string }[] = [], hold = 0): void {
    let html = '';
    if (title) {
      const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;');
      const item = (i: { ok: boolean; text: string }) => `<span class="${i.ok ? 'ok' : 'no'}">${i.ok ? '✓' : '✗'} ${esc(i.text)}</span>`;
      html = `<div class="obj-title">${esc(title)}</div><div>${items.map(item).join('')}</div>`;
      if (hold > 0) {
        const pct = Math.min(100, hold * 100);
        html += `<div class="obj-hold">Hold it… <span class="bar"><span style="width:${pct.toFixed(0)}%"></span></span></div>`;
      }
    }
    if (html === this.objectiveText) return;
    this.objectiveText = html;
    this.objective.innerHTML = html;
    this.objective.style.display = html ? 'block' : 'none';
  }

  showMoored(
    stats: { seconds: number; events: ContactEvent[]; title?: string; extra?: string; score?: Score; best?: number; isBest?: boolean },
    onRetry: () => void,
    onMenu: () => void,
  ): void {
    const sc = stats.score;
    const scoreHtml = sc
      ? `<div class="score"><div class="score-total">${sc.total} <span>/ ${sc.max}</span>${stats.isBest ? '<em>new best!</em>' : stats.best ? `<em class="old">best ${stats.best}</em>` : ''}</div>
         <table>${sc.parts.map((p) => `<tr><td>${p.label}</td><td class="pts">${p.points}<span>/${p.max}</span></td><td class="why">${p.detail}</td></tr>`).join('')}</table></div>`
      : '';
    const bumps = stats.events.filter((e) => e.severity === 'bump').length;
    const touches = stats.events.filter((e) => e.severity === 'touch').length;
    const worst = stats.events.reduce((m, e) => Math.max(m, e.speed), 0);
    const mm = Math.floor(stats.seconds / 60);
    const ss = Math.round(stats.seconds % 60).toString().padStart(2, '0');
    this.card.className = 'gameover success';
    this.card.innerHTML = `
      <div class="gameover-card">
        <h2>${stats.title ?? 'Moored'}</h2>
        <p>Time ${mm}:${ss} · ${touches} touch${touches === 1 ? '' : 'es'} · ${bumps} bump${bumps === 1 ? '' : 's'}${worst > 0 ? ` · hardest contact ${kn(worst)}` : ''}</p>${stats.extra ? `<p class="detail">${stats.extra}</p>` : ''}${scoreHtml}
        <div class="menu-buttons">
          <button type="button" class="secondary" data-k="menu">Menu</button>
          <button type="button" data-k="retry">Retry same run</button>
        </div>
      </div>`;
    this.wireButtons(onRetry, onMenu);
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
    this.card.className = 'gameover';
    this.wireButtons(onRetry, onMenu);
  }

  private wireButtons(onRetry: () => void, onMenu: () => void): void {
    this.card.querySelector('[data-k="retry"]')!.addEventListener('click', () => {
      this.hideCrash();
      onRetry();
    });
    this.card.querySelector('[data-k="menu"]')!.addEventListener('click', () => {
      this.hideCrash();
      onMenu();
    });
    this.setObjective(null);
    this.card.style.display = 'flex';
  }

  hideCrash(): void {
    this.card.style.display = 'none';
  }
}
