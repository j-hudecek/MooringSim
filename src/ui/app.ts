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
import { handmadeMaps } from '../maps';
import type { World } from '../physics/world';
import { PHYSICS_DT, createWorld, initialBoatState, stepWorld } from '../physics/world';
import { Renderer } from '../render/renderer';
import { drawHud } from './hud';
import type { RunSettings } from './menu';
import { Menu } from './menu';
import { TouchControls } from './touchControls';

interface Run { world: World; map: MapData; seed: number }

export class App {
  private renderer: Renderer;
  private keyboard = new KeyboardInput();
  private gamepad = new GamepadInput();
  private touch: TouchControls;
  private input: InputManager;
  private menu: Menu;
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
      handmadeMaps,
      (s) => this.start(s),
      () => this.resume(),
    );
    this.menu.show(false);
    window.addEventListener('keydown', (e) => this.hotkey(e));
    // Console hook only in dev mode: the world holds the hidden prop handedness.
    if (this.devMode) (window as unknown as { sailsim?: unknown }).sailsim = { app: this };
  }

  get world(): World | null {
    return this.run?.world ?? null;
  }

  start(s: RunSettings): void {
    const map = handmadeMaps.find((m) => m.id === s.mapId) ?? handmadeMaps[0]!;
    const base = boats[s.boatId] ?? Object.values(boats)[0]!;
    const rng = createRng(s.seed);
    // Prop handedness drawn per run from the run seed; never shown to the player.
    const cfg = withRandomProp(base, rng.fork('prop'));
    const env = createEnvironment(map, rng.fork('env'));
    const world = createWorld(cfg, env, initialBoatState(map.start.pos, map.start.heading, map.start.speed));
    this.run = { world, map, seed: s.seed };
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
      if (!this.paused && !this.menu.visible) {
        this.acc += realDt;
        while (this.acc >= PHYSICS_DT) {
          this.input.apply(run.world.controls, PHYSICS_DT);
          stepWorld(run.world);
          this.acc -= PHYSICS_DT;
        }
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
