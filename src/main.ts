// App entry. Owner: render-ui stream. Keep it thin: logic lives in src/ui, src/render, src/input.

import { App } from './ui/app';

const app = new App(document.getElementById('app')!, document.getElementById('view') as HTMLCanvasElement);
requestAnimationFrame(app.loop);
