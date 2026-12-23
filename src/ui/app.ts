// App shell: menu → run (world + env + seeded random prop) → fixed-step loop.
// Owner: render-ui stream.

import { boats, withRandomProp } from '../boats';
import { createRng } from '../core/rng';
import type { MapData } from '../core/types';
import { createEnvironment } from '../environment';
import { attachCameraControls } from '../input/cameraControls';
import { GamepadInput } from '../input/gamepad';
import { InputManager } from '../input/input';
import { isTypingTarget, KeyboardInput } from '../input/keyboard';
import { MAP_TYPES, generateMap, handmadeMaps } from '../maps';
import type { MapType } from '../maps';
import { fitMapToBoat } from '../maps/fit';
import { createContactState } from '../physics/contact';
import type { SecureStatus } from '../game/crew';
import { Crew, LinesObjective, SECURED_HOLD, nearestShore, shoreGeometry } from '../game/crew';
import type { ObjectiveStatus } from '../game/objective';
import type { Score } from '../game/score';
import { computeScore } from '../game/score';
import { centroid } from '../maps/geometry';
import { MooringObjective, targetBerth } from '../game/objective';
import type { World } from '../physics/world';
import { PHYSICS_DT, createWorld, initialBoatState, stepWorld } from '../physics/world';
import type { Vec2 } from '../core/math';
import { boatPointWorld } from '../physics/lines';
import { hitRadius } from '../render/linesLayer';
import { Renderer } from '../render/renderer';
import { CrewPanel } from './crewPanel';
import { HelpWindow } from './help';
import { drawHud } from './hud';
import type { RunSettings } from './menu';
import { Menu } from './menu';
import { Notices, describeImpact } from './notices';
import { TouchControls } from './touchControls';

interface Run {
  world: World;
  map: MapData;
  seed: number;
  settings: RunSettings;
  seenEvents: number;
  objective: MooringObjective;
  status: ObjectiveStatus | null;
  /** Lines mode only. */
  crew: Crew | null;
  secureObjective: LinesObjective | null;
  secure: SecureStatus | null;
  seenLineEvents: number;
  selected: number | null;
  selectedLine: number | null;
  /** Crew commands given (lines mode), for the score. */
  commands: number;
  lastHold: string;
  /** Computed once when the run finishes. */
  result: { score: Score; best: number; isBest: boolean } | null;
}

const dist = (a: Vec2, b: Vec2): number => Math.hypot(a.x - b.x, a.y - b.y);

function distToSegment(p: Vec2, a: Vec2, b: Vec2): number {
  const dx = b.x - a.x, dy = b.y - a.y, L2 = dx * dx + dy * dy;
  const t = L2 > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / L2)) : 0;
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}

const GENERATED_PREFIX = 'gen:';
const GENERATED_NAMES: Record<MapType, string> = {
  marina: 'Generated: marina finger berth',
  riverPier: 'Generated: river pier',
  harbourWall: 'Generated: harbour wall',
  fuelDock: 'Generated: fuel dock',
  buoyField: 'Generated: mooring buoy field',
};

export class App {
  private renderer: Renderer;
  private keyboard = new KeyboardInput();
  private gamepad = new GamepadInput();
  private touch: TouchControls;
  private input: InputManager;
  private menu: Menu;
  private notices: Notices;
  private help: HelpWindow;
  private crewPanel: CrewPanel;
  private heldKeys = new Set<string>();
  private panelTimer = 0;
  private run: Run | null = null;
  private paused = false;
  private debug = false;
  private fendersOut = true;
  /** Explicit dev mode (URL ?dev): reveals prop handedness in the debug overlay. */
  readonly devMode: boolean;
  private acc = 0;
  private last = performance.now();

  constructor(root: HTMLElement, canvas: HTMLCanvasElement) {
    this.devMode = new URLSearchParams(location.search).has('dev');
    this.renderer = new Renderer(canvas);
    attachCameraControls(canvas, this.renderer.camera, {
      click: (p) => this.click(p),
      rightClick: (p) => this.rightClick(p),
    });
    this.touch = new TouchControls(root);
    this.gamepad.autoCentre = () => this.keyboard.autoCentre;
    this.input = new InputManager([this.keyboard, this.gamepad, this.touch]);
    this.menu = new Menu(
      root,
      Object.values(boats),
      [...handmadeMaps, ...MAP_TYPES.map((t) => ({ id: GENERATED_PREFIX + t, name: GENERATED_NAMES[t] }))],
      (s) => this.start(s),
      () => this.resume(),
    );
    this.notices = new Notices(root);
    this.help = new HelpWindow(root);
    this.crewPanel = new CrewPanel(
      root,
      (id) => this.selectCrew(id),
      (id) => { if (this.run) this.run.selectedLine = id; },
      (id) => this.letGo(id),
    );
    this.menu.show(false);
    window.addEventListener('keydown', (e) => this.hotkey(e));
    window.addEventListener('keyup', (e) => this.heldKeys.delete(e.code));
    window.addEventListener('blur', () => this.heldKeys.clear());
    // Console hook only in dev mode: the world holds the hidden prop handedness.
    if (this.devMode) (window as unknown as { sailsim?: unknown }).sailsim = { app: this };
  }

  get world(): World | null {
    return this.run?.world ?? null;
  }

  start(s: RunSettings): void {
    const base = boats[s.boatId] ?? Object.values(boats)[0]!;
    const size = { loa: base.loa, beam: base.beam };
    let map: MapData;
    let note: string | null = null;
    if (s.mapId.startsWith(GENERATED_PREFIX)) {
      const type = s.mapId.slice(GENERATED_PREFIX.length) as MapType;
      map = generateMap({ seed: s.seed, type, boatLoa: size.loa, boatBeam: size.beam, difficulty: 3 });
    } else {
      const chosen = handmadeMaps.find((m) => m.id === s.mapId) ?? handmadeMaps[0]!;
      ({ map, note } = fitMapToBoat(chosen, size, s.seed));
    }
    const rng = createRng(s.seed);
    // Prop handedness drawn per run from the run seed; never shown to the player.
    const cfg = withRandomProp(base, rng.fork('prop'));
    const env = createEnvironment(map, rng.fork('env'));
    const world = createWorld(cfg, env, initialBoatState(map.start.pos, map.start.heading, map.start.speed), undefined, createContactState(map));
    const lines = s.mode === 'lines';
    const geo = lines ? shoreGeometry(map) : null;
    this.run = {
      world, map, seed: s.seed, settings: s, seenEvents: 0,
      objective: new MooringObjective(targetBerth(map)), status: null,
      crew: geo ? new Crew(cfg, geo, world.lines) : null,
      secureObjective: geo ? new LinesObjective(map, geo) : null,
      secure: null, seenLineEvents: 0, selected: null, selectedLine: null,
      commands: 0, lastHold: '', result: null,
    };
    this.crewPanel.setVisible(lines);
    this.help.showFirstTime();
    this.notices.hideCrash();
    this.notices.setObjective(null);
    if (note) this.notices.toast(note, 'info', 8);
    this.touch.configure(cfg);
    this.touch.setTouchVisible(s.touch);
    this.renderer.reset(world);
    this.paused = false;
    this.acc = 0;
    this.menu.hide();
  }

  resume(): void {
    if (this.run) this.menu.hide();
  }

  loop = (now: number): void => {
    const realDt = Math.min(0.25, (now - this.last) / 1000);
    this.last = now;
    const run = this.run;
    if (run) {
      if (!this.paused && !this.menu.visible && !this.over(run)) {
        run.world.contacts.fendersOut = this.fendersOut;
        this.acc += realDt;
        while (this.acc >= PHYSICS_DT && !this.over(run)) {
          this.step(run);
          this.acc -= PHYSICS_DT;
        }
      }
      if (!this.menu.visible) {
        this.reportContacts(run);
        this.reportLines(run);
        this.reportObjective(run);
      }
      this.panelTimer -= realDt;
      if (run.crew && this.panelTimer <= 0) {
        this.panelTimer = 0.12;
        this.crewPanel.render(run.crew, run.world.boat, run.selected, run.selectedLine, this.hint(run));
      }
      this.renderer.draw(run.world, run.map, {
        debug: this.debug, devMode: this.devMode, fendersOut: this.fendersOut,
        lines: run.crew ? { crew: run.crew, selected: run.selected, selectedLine: run.selectedLine } : undefined,
      }, realDt);
      drawHud(this.renderer.ctx, run.world, this.renderer.camera, {
        autoCentre: this.keyboard.autoCentre,
        autoNeutral: this.keyboard.autoNeutral,
        paused: this.paused,
        status: this.devMode ? `DEV MODE · seed ${run.seed}` : undefined,
      });
      this.touch.render(run.world.controls);
    }
    requestAnimationFrame(this.loop);
  };

  private over(run: Run): boolean {
    if (run.world.contacts.crash) return true;
    return run.secureObjective ? run.secureObjective.done : run.objective.done;
  }

  private step(run: Run): void {
    const w = run.world;
    this.input.apply(w.controls, PHYSICS_DT);
    if (run.crew) {
      run.crew.update(w.boat, PHYSICS_DT);
      const hold = this.crewPanel.hold ?? (run.selectedLine !== null && (this.heldKeys.has('BracketLeft') || this.heldKeys.has('BracketRight'))
        ? { id: run.selectedLine, dir: this.heldKeys.has('BracketLeft') ? -1 : 1 } : null);
      const holdKey = hold ? `${hold.id}:${hold.dir}` : '';
      if (holdKey && holdKey !== run.lastHold) run.commands++;
      run.lastHold = holdKey;
      if (hold) {
        const msg = run.crew.adjustLine(w.boat, hold.id, hold.dir, PHYSICS_DT);
        if (msg && w.t - this.lastHaulMsg > 3) {
          this.lastHaulMsg = w.t;
          this.notices.toast(msg, 'warn');
        }
      }
    }
    stepWorld(w);
    if (run.secureObjective) run.secure = run.secureObjective.update(w.boat, w.cfg, w.lines, w.t, PHYSICS_DT);
    else run.status = run.objective.update(w.boat, w.cfg, w.t, PHYSICS_DT);
  }

  private lastHaulMsg = -Infinity;

  private reportLines(run: Run): void {
    const ev = run.world.lines.events;
    for (; run.seenLineEvents < ev.length; run.seenLineEvents++) {
      const e = ev[run.seenLineEvents]!;
      const label = run.crew?.station(e.line.cleatId)?.label ?? e.line.cleatId;
      this.notices.toast(`The ${label} line parted at ${(e.load / 1000).toFixed(1)} kN! Too much speed on the line.`, 'warn', 6);
      if (run.selectedLine === e.line.id) run.selectedLine = null;
    }
    const msgs = run.crew?.messages;
    if (msgs?.length) for (const m of msgs.splice(0)) this.notices.toast(m.text, m.level);
  }

  private selectCrew(id: number): void {
    const run = this.run;
    if (!run?.crew || id >= run.crew.members.length) return;
    run.selected = run.selected === id ? null : id;
  }

  private letGo(id: number): void {
    const run = this.run;
    if (!run?.crew) return;
    run.crew.letGo(id);
    run.commands++;
    if (run.selectedLine === id) run.selectedLine = null;
  }

  private act(r: { ok: boolean; text: string }): void {
    if (this.run) this.run.commands++;
    this.notices.toast(r.text, r.ok ? 'info' : 'warn', r.ok ? 2.5 : 4);
  }

  /** Left click on the water/boat in lines mode: select crew, send them, use cleats, hook buoys, pick lines. */
  private click(screen: Vec2): void {
    const run = this.run;
    const crew = run?.crew;
    if (!run || !crew || this.menu.visible || this.over(run)) return;
    const s = run.world.boat;
    const p = this.renderer.camera.screenToWorld(screen);
    const px = 1 / this.renderer.camera.zoom;
    // 1. A crew member.
    for (const m of crew.members) {
      if (dist(crew.worldPos(s, m), p) > hitRadius(0.5, px, 10)) continue;
      // The selected hand standing at a cleat: pick up (or put down) its line to carry along the deck.
      if (m.id === run.selected && m.aboard && !m.task && m.station && m.station !== 'cockpit') return this.act(crew.goToStation(s, m.id, m.station));
      return this.selectCrew(m.id);
    }
    const sel = run.selected;
    if (sel !== null) {
      // 2. A deck station.
      let best: { id: string; d: number } | null = null;
      for (const st of crew.stations) {
        const d = dist(boatPointWorld(s, st.pos), p);
        if (d <= hitRadius(0.6, px, 10) && (!best || d < best.d)) best = { id: st.id, d };
      }
      if (best) return this.act(crew.goToStation(s, sel, best.id));
      // 3. A buoy.
      const bi = crew.geo.buoys.findIndex((b) => dist(b, p) <= hitRadius(1.2, px, 12));
      if (bi >= 0) return this.act(crew.hookBuoy(s, sel, bi));
      // 4. A pile: lasso it.
      const pi = crew.geo.piles.findIndex((q) => dist(q.pos, p) <= hitRadius(q.radius + 0.4, px, 10));
      if (pi >= 0) return this.act(crew.lassoPile(s, sel, pi));
      // 5. A shore cleat or bollard.
      let ci = -1, cd = hitRadius(0.8, px, 10);
      crew.geo.cleats.forEach((c, i) => {
        const d = dist(c.pos, p);
        if (d <= cd) { cd = d; ci = i; }
      });
      if (ci >= 0) return this.act(crew.useShoreCleat(s, sel, ci));
    }
    // 6. A line.
    for (const l of crew.lines.lines) {
      if (distToSegment(p, boatPointWorld(s, l.boatPoint), l.anchor) <= hitRadius(0.4, px, 8)) {
        run.selectedLine = l.id;
        return;
      }
    }
    run.selectedLine = null;
    if (sel !== null && !crew.members[sel]?.task) run.selected = null;
  }

  private rightClick(screen: Vec2): void {
    const run = this.run;
    if (!run || this.menu.visible) return;
    const cam = this.renderer.camera;
    this.renderer.transit.toggle(cam.screenToWorld(screen), run.map, hitRadius(2, 1 / cam.zoom, 14));
  }

  /** One-line context help for the crew panel. */
  private hint(run: Run): string {
    const crew = run.crew!;
    const n = crew.members.length;
    if (run.selected === null) {
      if (run.selectedLine !== null) return 'Hold [ to haul in, ] to ease, Del to let go.';
      return `Select a crew member: keys 1–${n}, or click them.`;
    }
    const m = crew.members[run.selected]!;
    const s = run.world.boat;
    if (m.task) return `Crew ${m.id + 1} is busy.`;
    if (!m.aboard) return m.holding ? 'Click a shore cleat or bollard to make the line fast.' : 'Click a shore cleat to walk there, or a deck cleat to step back aboard.';
    const lead = m.lead ? crew.station(m.lead) : undefined;
    const piles = crew.geo.piles.length > 0 ? ', click a pile to lasso it (3 m, under 1.5 kn)' : '';
    if (lead) {
      const where = m.station ? `at the ${crew.station(m.station)!.label}` : 'on deck';
      return `Carrying the ${lead.label} line ${where}: click a deck cleat to walk it there, a shore cleat to take it ashore${piles}. Click them again to put it down.`;
    }
    if (!m.station || m.station === 'cockpit') return 'Click a deck cleat (bow, midships, stern) to send them there.';
    const st = crew.station(m.station)!;
    if (crew.lineInUse(st.id)) return `The ${st.label} line is out. Send them to another cleat.`;
    const buoyBerth = run.secureObjective && crew.geo.buoys.length > 0 && run.map.berths.find((b) => b.id === run.map.targetBerthId)?.kind === 'buoy';
    if (buoyBerth && st.pos.x > 0.25 * crew.cfg.loa) return 'Bring the bow to the buoy and click it to hook it (2.2 m reach, under 1.2 kn).';
    const sh = crew.shoreFrom(s, st.pos);
    const gap = sh ? `${sh.gap.toFixed(1)} m` : 'no pontoon nearby';
    return `Click a green-ringed shore cleat to take the line ashore (gap from ${st.label}: ${gap}, max 1.2 m)${piles}. Click them again to pick up the line and carry it along the deck.`;
  }

  private reportContacts(run: Run): void {
    const events = run.world.contacts.events;
    for (; run.seenEvents < events.length; run.seenEvents++) {
      const ev = events[run.seenEvents]!;
      if (ev.severity === 'bump') this.notices.toast(`Bump! ${describeImpact(ev)}`, 'warn');
    }
    const crash = run.world.contacts.crash;
    if (crash && !this.notices.crashVisible) {
      this.notices.showCrash(
        crash,
        () => this.start(run.settings),
        () => this.menu.show(false),
      );
    }
  }

  private reportObjective(run: Run): void {
    if (run.world.contacts.crash) return;
    if (run.secureObjective) {
      const st = run.secure;
      if (run.secureObjective.done && !this.notices.crashVisible) {
        const n = run.world.lines.lines.length;
        this.notices.showMoored(
          { seconds: run.secureObjective.doneAt, events: run.world.contacts.events, title: 'Made fast', extra: `${n} line${n === 1 ? '' : 's'} ashore`, ...this.result(run, run.secureObjective.doneAt) },
          () => this.start(run.settings),
          () => this.menu.show(false),
        );
        return;
      }
      if (st?.active && !st.done) this.notices.setChecklist(st.title, st.items, st.held / SECURED_HOLD);
      else this.notices.setChecklist(null);
      return;
    }
    if (run.objective.done && !this.notices.crashVisible) {
      this.notices.showMoored(
        { seconds: run.objective.doneAt, events: run.world.contacts.events, ...this.result(run, run.objective.doneAt) },
        () => this.start(run.settings),
        () => this.menu.show(false),
      );
      return;
    }
    this.notices.setObjective(run.status);
  }

  /** Score the finished run once, and keep the best per map, boat and mode. */
  private result(run: Run, seconds: number): { score: Score; best: number; isBest: boolean } {
    if (run.result) return run.result;
    const map = run.map;
    const berth = map.berths.find((b) => b.id === map.targetBerthId);
    let target = berth ? centroid(berth.zone) : null;
    if (run.crew) {
      const buoy = berth?.kind === 'buoy' ? run.crew.geo.buoys.reduce<Vec2 | null>((a, b) => (!a || dist(b, target!) < dist(a, target!) ? b : a), null) : null;
      target = buoy ?? target ?? nearestShore(map.start.pos, run.crew.geo)?.landing ?? null;
    }
    const events = run.world.contacts.events;
    const idealCommands = berth?.kind === 'buoy' ? 2 : 4;
    const score = computeScore({
      mode: run.settings.mode,
      seconds,
      distance: target ? dist(map.start.pos, target) : 0,
      cfg: run.world.cfg,
      touches: events.filter((e) => e.severity === 'touch').length,
      bumps: events.filter((e) => e.severity === 'bump').length,
      crewCommands: run.commands,
      idealCommands,
      partedLines: run.world.lines.events.length,
    });
    const key = `sailsim.best.${map.id}.${run.world.cfg.id}.${run.settings.mode}`;
    let best = 0;
    try { best = Number(localStorage.getItem(key)) || 0; } catch { /* private mode */ }
    const isBest = score.total > best;
    if (isBest) try { localStorage.setItem(key, String(score.total)); } catch { /* ignore */ }
    run.result = { score, best: Math.max(best, score.total), isBest };
    return run.result;
  }

  private hotkey(e: KeyboardEvent): void {
    if (isTypingTarget(e) && e.code !== 'Escape') return;
    switch (e.code) {
      case 'Escape':
        if (this.menu.visible) this.resume();
        else this.menu.show(!!this.run);
        break;
      case 'Tab':
        e.preventDefault();
        this.debug = !this.debug;
        break;
      case 'KeyV':
        this.renderer.camera.cycleMode();
        break;
      case 'KeyR':
        this.keyboard.autoCentre = !this.keyboard.autoCentre;
        break;
      case 'KeyT':
        this.keyboard.autoNeutral = !this.keyboard.autoNeutral;
        break;
      case 'KeyH':
        this.help.toggle();
        break;
      case 'Digit1': case 'Digit2': case 'Digit3': case 'Digit4': case 'Digit5': case 'Digit6':
        this.selectCrew(Number(e.code.slice(5)) - 1);
        break;
      case 'BracketLeft':
      case 'BracketRight':
        this.heldKeys.add(e.code);
        break;
      case 'Delete':
      case 'Backspace':
        if (this.run?.selectedLine != null) this.letGo(this.run.selectedLine);
        break;
      case 'KeyF':
        this.fendersOut = !this.fendersOut;
        break;
      case 'KeyP':
        this.paused = !this.paused;
        break;
      case 'Equal':
      case 'NumpadAdd':
        this.renderer.camera.zoomBy(1.25);
        break;
      case 'Minus':
      case 'NumpadSubtract':
        this.renderer.camera.zoomBy(0.8);
        break;
    }
  }
}
