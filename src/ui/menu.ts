// Start menu: pick boat and map, seed the run. Owner: render-ui stream.

import type { BoatConfig, MapData } from '../core/types';

/** precision: stop inside the berth box, straight, for 5 s. lines: crew make the boat fast. */
export type GameMode = 'precision' | 'lines';

export interface RunSettings {
  boatId: string;
  mapId: string;
  mode: GameMode;
  seed: number;
  touch: boolean;
}

export const freshSeed = (): number => (Math.random() * 0xffffffff) >>> 0;

export class Menu {
  readonly root: HTMLDivElement;
  private boatSel: HTMLSelectElement;
  private mapSel: HTMLSelectElement;
  private modeSel: HTMLSelectElement;
  private seedIn: HTMLInputElement;
  private touchIn: HTMLInputElement;
  private resumeBtn: HTMLButtonElement;

  constructor(parent: HTMLElement, boats: BoatConfig[], maps: Pick<MapData, 'id' | 'name'>[], private onStart: (s: RunSettings) => void, private onResume: () => void) {
    this.root = document.createElement('div');
    this.root.className = 'menu';
    const card = document.createElement('div');
    card.className = 'menu-card';
    card.innerHTML = `
      <h1>SailSim</h1>
      <p class="sub">Close-quarters handling under engine</p>
      <label>Boat <select data-k="boat"></select></label>
      <label>Map <select data-k="map"></select></label>
      <label>Mode <select data-k="mode">
        <option value="lines">Lines and crew</option>
        <option value="precision">Precision berthing</option>
      </select></label>
      <label>Seed <span class="seed-row"><input data-k="seed" inputmode="numeric" /><button type="button" data-k="reroll" title="New seed">⟳</button></span></label>
      <label class="check"><input type="checkbox" data-k="touch" /> On-screen wheel and lever</label>
      <div class="menu-buttons"><button type="button" data-k="resume" class="secondary">Resume</button><button type="button" data-k="start">Start run</button></div>
      <details><summary>Controls</summary><pre>
W / S   lever (detent at neutral)   Space  neutral   T  auto-neutral
A / D   wheel                       R      wheel auto-centre
Q / E   bow thruster                Z / C  stern thruster
F fenders  G ground track  right-click transit mark  H all keys
V camera mode  Tab overlay  P pause  Esc menu
Mouse: wheel = zoom, drag = pan (V returns to follow)
Gamepad: L-stick wheel, R-stick lever, LB/RB bow, LT/RT stern, A neutral</pre></details>`;
    this.root.append(card);
    parent.append(this.root);
    const q = <T extends HTMLElement>(k: string): T => card.querySelector(`[data-k="${k}"]`) as T;
    this.boatSel = q('boat');
    this.mapSel = q('map');
    this.modeSel = q('mode');
    this.seedIn = q('seed');
    this.touchIn = q('touch');
    this.resumeBtn = q('resume');
    for (const b of boats) this.boatSel.add(new Option(b.name, b.id));
    for (const m of maps) this.mapSel.add(new Option(m.name, m.id));
    this.seedIn.value = String(freshSeed());
    this.touchIn.checked = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;
    q<HTMLButtonElement>('reroll').addEventListener('click', () => (this.seedIn.value = String(freshSeed())));
    q<HTMLButtonElement>('start').addEventListener('click', () => this.start());
    this.resumeBtn.addEventListener('click', () => this.onResume());
    card.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') this.start();
    });
  }

  get visible(): boolean {
    return this.root.style.display !== 'none';
  }

  show(canResume: boolean): void {
    this.root.style.display = 'flex';
    this.resumeBtn.style.display = canResume ? '' : 'none';
  }

  hide(): void {
    this.root.style.display = 'none';
    (document.activeElement as HTMLElement | null)?.blur?.();
  }

  private start(): void {
    const parsed = Number.parseInt(this.seedIn.value, 10);
    const seed = Number.isFinite(parsed) ? parsed >>> 0 : freshSeed();
    this.onStart({ boatId: this.boatSel.value, mapId: this.mapSel.value, mode: this.modeSel.value as GameMode, seed, touch: this.touchIn.checked });
    // Next run gets a fresh seed by default (prop handedness is redrawn per run).
    this.seedIn.value = String(freshSeed());
  }
}
