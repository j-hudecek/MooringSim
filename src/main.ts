// App entry: fixed-step loop wiring physics, input and rendering.
// Owner: render-ui stream (keep it thin; logic belongs in modules).

import { boats, withRandomProp } from './boats';
import { KNOT } from './core/math';
import { createRng } from './core/rng';
import { createEnvironment } from './environment';
import { openWater } from './maps';
import { KeyboardInput } from './input/keyboard';
import { PHYSICS_DT, createWorld, initialBoatState, stepWorld } from './physics/world';
import { Renderer } from './render/renderer';

const map = openWater;
const rng = createRng(map.seed ?? Date.now());
const cfg = withRandomProp(boats.yacht32!, rng.fork('prop'));
const world = createWorld(cfg, createEnvironment(map, rng.fork('env')), initialBoatState(map.start.pos, map.start.heading, map.start.speed));

const renderer = new Renderer(document.getElementById('view') as HTMLCanvasElement);
const input = new KeyboardInput();
const hud = document.getElementById('hud')!;

let acc = 0;
let last = performance.now();
function frame(now: number): void {
  acc += Math.min(0.25, (now - last) / 1000);
  last = now;
  while (acc >= PHYSICS_DT) {
    input.apply(world.controls, PHYSICS_DT);
    stepWorld(world);
    acc -= PHYSICS_DT;
  }
  renderer.draw(world, map);
  const b = world.boat;
  hud.textContent =
    `${cfg.name}\n` +
    `STW  ${(b.u / KNOT).toFixed(2)} kn  sway ${(b.v / KNOT).toFixed(2)} kn\n` +
    `HDG  ${((((90 - (b.heading * 180) / Math.PI) % 360) + 360) % 360).toFixed(0)}°\n` +
    `Wheel ${(world.controls.wheel * 100).toFixed(0)}%  Rudder ${((b.act.rudderAngle * 180) / Math.PI).toFixed(0)}°\n` +
    `Lever ${(world.controls.lever * 100).toFixed(0)}%  Gear ${b.act.gear}\n` +
    `W/S lever · A/D wheel · Space neutral · Q/E bow thruster`;
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
