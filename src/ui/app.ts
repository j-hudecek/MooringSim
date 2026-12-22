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
import type { ObjectiveStatus } from '../game/objective';
import { MooringObjective, targetBerth } from '../game/objective';
import type { World } from '../physics/world';
import { PHYSICS_DT, createWorld, initialBoatState, stepWorld } from '../physics/world';
import { Renderer } from '../render/renderer';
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
    attachCameraControls(canvas, this.renderer.camera);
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
    this.menu.show(false);
    window.addEventListener('keydown', (e) => this.hotkey(e));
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
    this.run = { world, map, seed: s.seed, settings: s, seenEvents: 0, objective: new MooringObjective(targetBerth(map)), status: null };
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
      const over = !!run.world.contacts.crash || run.objective.done;
      if (!this.paused && !this.menu.visible && !over) {
        run.world.contacts.fendersOut = this.fendersOut;
        this.acc += realDt;
        while (this.acc >= PHYSICS_DT && !run.world.contacts.crash && !run.objective.done) {
          this.input.apply(run.world.controls, PHYSICS_DT);
          stepWorld(run.world);
          run.status = run.objective.update(run.world.boat, run.world.cfg, run.world.t, PHYSICS_DT);
          this.acc -= PHYSICS_DT;
        }
        this.reportContacts(run);
        this.reportObjective(run);
      }
      this.renderer.draw(run.world, run.map, { debug: this.debug, devMode: this.devMode, fendersOut: this.fendersOut }, realDt);
      drawHud(this.renderer.ctx, run.world, this.renderer.camera, {
        autoCentre: this.keyboard.autoCentre,
        paused: this.paused,
        status: this.devMode ? `DEV MODE · seed ${run.seed}` : undefined,
      });
      this.touch.render(run.world.controls);
    }
    requestAnimationFrame(this.loop);
  };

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
    if (run.objective.done && !this.notices.crashVisible) {
      this.notices.showMoored(
        { seconds: run.objective.doneAt, events: run.world.contacts.events },
        () => this.start(run.settings),
        () => this.menu.show(false),
      );
      return;
    }
    this.notices.setObjective(run.status);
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
