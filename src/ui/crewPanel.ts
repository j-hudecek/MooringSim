// Lines-mode crew panel: who is where, the lines that are fast (with load and
// haul/ease/let-go buttons), and a context hint. Owner: render-ui stream.

import type { BoatState } from '../core/types';
import type { Crew, CrewMember } from '../game/crew';
import { lineSpan } from '../physics/lines';
import { CREW_COLORS } from '../render/linesLayer';

export function crewStatus(crew: Crew, m: CrewMember): string {
  const t = m.task;
  const label = (id: string) => crew.station(id)?.label ?? id;
  if (t) {
    switch (t.kind) {
      case 'deckWalk': return `→ ${label(t.to)}${m.lead ? ` with ${label(m.lead)} line` : ''}`;
      case 'jump': return 'stepping ashore';
      case 'shoreWalk': return t.carry ? `taking ${label(t.carry)} line` : 'walking ashore';
      case 'makeFast': return 'making fast';
      case 'throw': return 'throwing line';
      case 'hook': return 'hooking buoy';
      case 'lasso': return 'lassoing pile';
      case 'board': return 'stepping aboard';
    }
  }
  if (!m.aboard) return m.holding ? `ashore, holding ${label(m.holding)} line` : 'ashore';
  const at = m.station ? label(m.station) : 'on deck';
  return m.lead ? `${at}, with ${label(m.lead)} line` : at;
}

export class CrewPanel {
  readonly el: HTMLDivElement;
  private crewBox: HTMLDivElement;
  private lineBox: HTMLDivElement;
  private hintEl: HTMLDivElement;
  private signature = '';
  /** Line haul/ease button currently held: dir −1 haul, +1 ease. */
  hold: { id: number; dir: number } | null = null;

  constructor(
    parent: HTMLElement,
    private onSelectCrew: (id: number) => void,
    private onSelectLine: (id: number) => void,
    private onLetGo: (id: number) => void,
  ) {
    this.el = document.createElement('div');
    this.el.className = 'crew-panel';
    this.el.innerHTML = `<div class="cp-title">Crew</div><div class="cp-crew"></div><div class="cp-title">Lines</div><div class="cp-lines"></div><div class="cp-hint"></div>`;
    this.crewBox = this.el.querySelector('.cp-crew')!;
    this.lineBox = this.el.querySelector('.cp-lines')!;
    this.hintEl = this.el.querySelector('.cp-hint')!;
    this.el.style.display = 'none';
    parent.append(this.el);
    window.addEventListener('pointerup', () => (this.hold = null));
    window.addEventListener('blur', () => (this.hold = null));
  }

  setVisible(v: boolean): void {
    this.el.style.display = v ? 'block' : 'none';
    if (!v) this.signature = '';
  }

  render(crew: Crew, s: BoatState, selected: number | null, selectedLine: number | null, hint: string): void {
    const sig = `${crew.members.length}|${crew.lines.lines.map((l) => l.id).join(',')}`;
    if (sig !== this.signature) this.build(crew, sig);
    crew.members.forEach((m, i) => {
      const b = this.crewBox.children[i] as HTMLElement;
      b.classList.toggle('sel', m.id === selected);
      (b.querySelector('.st') as HTMLElement).textContent = crewStatus(crew, m);
    });
    crew.lines.lines.forEach((l, i) => {
      const row = this.lineBox.children[i] as HTMLElement;
      row.classList.toggle('sel', l.id === selectedLine);
      const slack = l.length - lineSpan(s, l);
      const load = l.tension >= 1000 ? `${(l.tension / 1000).toFixed(1)} kN` : `${Math.round(l.tension)} N`;
      (row.querySelector('.ln') as HTMLElement).textContent =
        `${crew.station(l.cleatId)?.label ?? l.cleatId} → ${l.anchorLabel} · ${l.length.toFixed(1)} m · ${slack > 0.05 ? 'slack' : load}`;
    });
    if (crew.lines.lines.length === 0) this.lineBox.textContent = 'none yet';
    this.hintEl.textContent = hint;
  }

  private build(crew: Crew, sig: string): void {
    this.signature = sig;
    this.crewBox.textContent = '';
    for (const m of crew.members) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'cp-member';
      b.style.borderLeftColor = CREW_COLORS[m.id % CREW_COLORS.length]!;
      b.innerHTML = `<b>${m.id + 1}</b> <span class="st"></span>`;
      b.addEventListener('click', () => {
        this.onSelectCrew(m.id);
        b.blur();
      });
      this.crewBox.append(b);
    }
    this.lineBox.textContent = '';
    for (const l of crew.lines.lines) {
      const row = document.createElement('div');
      row.className = 'cp-line';
      row.innerHTML = `<span class="ln"></span><span class="cp-btns"><button type="button" data-d="-1" title="Haul in (hold, or [ )">haul</button><button type="button" data-d="1" title="Ease out (hold, or ] )">ease</button><button type="button" data-k="go" title="Let go (Del)">let go</button></span>`;
      row.addEventListener('click', () => this.onSelectLine(l.id));
      for (const btn of row.querySelectorAll<HTMLButtonElement>('[data-d]')) {
        btn.addEventListener('pointerdown', (e) => {
          e.preventDefault();
          this.onSelectLine(l.id);
          this.hold = { id: l.id, dir: Number(btn.dataset.d) };
        });
      }
      row.querySelector('[data-k="go"]')!.addEventListener('click', (e) => {
        e.stopPropagation();
        this.onLetGo(l.id);
      });
      this.lineBox.append(row);
    }
  }
}
