// Records the MooringSim feature demo (docs/mooringsim-demo.mp4): drives the
// dev server in headless Chrome and captures frames over the DevTools
// screencast. playwright-core is deliberately not a project dependency:
//   npm run dev                                  (in another terminal)
//   npm i --no-save playwright-core
//   node scripts/record-demo.mjs "http://localhost:5173/?dev" out
//   cd out && ffmpeg -f concat -safe 0 -i frames.txt -vsync cfr -r 30 \
//     -pix_fmt yuv420p -c:v libx264 -crf 27 -movflags +faststart demo.mp4
// Needs Chrome installed and ffmpeg on PATH.
import { chromium } from 'playwright-core';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const url = process.argv[2] ?? 'http://localhost:5173/?dev';
const out = process.argv[3] ?? './out';
const W = 1280, H = 720;

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const ctx = await browser.newContext({ viewport: { width: W, height: H } });
const page = await ctx.newPage();
// Frame capture over the DevTools screencast (no Playwright ffmpeg needed).
const framesDir = resolve(out, 'frames');
mkdirSync(framesDir, { recursive: true });
const frames = [];
const cdp = await ctx.newCDPSession(page);
let recording = false;
cdp.on('Page.screencastFrame', async (f) => {
  if (recording) {
    const file = join(framesDir, `f${String(frames.length).padStart(5, '0')}.jpg`);
    writeFileSync(file, Buffer.from(f.data, 'base64'));
    frames.push({ file, ts: f.metadata.timestamp });
  }
  await cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {});
});
const sleep = (ms) => page.waitForTimeout(ms);

await page.goto(url);
await page.waitForFunction(() => window.sailsim?.app);
// Hide the dev badge; keep the console hook.
await page.evaluate(() => {
  window.sailsim.app.devMode = false;
  const cap = document.createElement('div');
  cap.id = 'demo-caption';
  cap.style.cssText = 'position:fixed;top:14px;left:50%;transform:translateX(-50%);z-index:20;background:rgba(8,24,34,0.88);color:#ffd166;font:600 22px system-ui,sans-serif;padding:8px 18px;border-radius:8px;border:1px solid #2b5870;display:none;pointer-events:none;white-space:nowrap';
  document.body.append(cap);
  window.demoCaption = (t) => { cap.textContent = t; cap.style.display = t ? 'block' : 'none'; };
});
await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 88, maxWidth: W, maxHeight: H, everyNthFrame: 1 });
recording = true;
const caption = (t) => page.evaluate((t) => window.demoCaption(t), t);
const start = (s) => page.evaluate((s) => { const a = window.sailsim.app; a.notices.hideCrash(); a.start({ seed: 7, touch: false, ...s }); a.help.hide(); }, s);
const screenOf = (p) => page.evaluate((p) => window.sailsim.app.renderer.camera.worldToScreen(p), p);

// ── 1. Menu and keys window ──
await caption('MooringSim: close-quarters boat handling');
await sleep(1500);
await page.selectOption('select[data-k="boat"]', 'yacht32');
await page.selectOption('select[data-k="map"]', 'river-pier-alongside');
await page.selectOption('select[data-k="mode"]', 'lines');
await sleep(1200);
await page.click('button[data-k="start"]');
await caption('Every key at a glance (H)');
await sleep(2800);
await page.click('.help-close');

// ── 2. Wind, gusts, current ──
await start({ boatId: 'yacht32', mapId: 'mooring-buoy', mode: 'lines' });
await page.evaluate(() => { const a = window.sailsim.app; a.renderer.camera.targetZoom = 6; a.world.controls.lever = 0.45; });
await caption('Wind with gusts and whitecaps (Beaufort 4+), tidal stream');
await sleep(6500);

// ── 3. Bow thruster wash ──
await start({ boatId: 'yacht52', mapId: 'open-water', mode: 'precision' });
await page.evaluate(() => { window.sailsim.app.renderer.camera.targetZoom = 11; });
await caption('Bow thruster on the bigger boats, with visible wash');
await sleep(700);
await page.keyboard.down('q'); await sleep(2500); await page.keyboard.up('q');
await sleep(600);
await page.keyboard.down('e'); await sleep(2200); await page.keyboard.up('e');
await sleep(800);

// ── 4. Transit mark and prop walk ──
await start({ boatId: 'yacht32', mapId: 'open-water', mode: 'precision' });
await page.evaluate(() => { window.sailsim.app.renderer.camera.targetZoom = 5.5; });
await sleep(600);
await caption('Right-click a fixed object: bearing line plus a 4-second ghost');
const mark = await screenOf({ x: 45, y: 2 });
await page.mouse.click(mark.x, mark.y, { button: 'right' });
await page.keyboard.down('w'); await sleep(1300); await page.keyboard.up('w');
await sleep(2500);
await page.keyboard.down('a'); await sleep(700); await page.keyboard.up('a');
await sleep(3500);
await caption('Astern: rudder barely bites, prop walk kicks the stern (handedness is random)');
await page.keyboard.press('Space');
await page.keyboard.down('s'); await sleep(1600); await page.keyboard.up('s');
await sleep(4500);

// ── 5. Lines and crew ──
await start({ boatId: 'yacht32', mapId: 'open-water', mode: 'lines' });
await page.evaluate(() => {
  const a = window.sailsim.app, s = a.world.boat, crew = a.run.crew;
  // North side of the open-water pontoon, starboard side to, wind blowing her on.
  s.pos.x = 60; s.pos.y = 2 + 1.65 + 0.3; s.heading = 0; s.u = 0; s.v = 0; s.r = 0;
  for (const [i, id] of [[0, 'bowS'], [1, 'sternS']]) { const m = crew.members[i]; m.station = id; m.pos = { ...crew.station(id).pos }; }
  a.renderer.camera.targetZoom = 20;
  a.renderer.camera.snapTo(s);
});
await caption('Lines mode: crew step ashore and make the lines fast');
await sleep(1200);
// Shore cleat ahead of the bow / astern of the stern, picked in world coordinates.
const cleatFor = (id, dx) => page.evaluate(([id, dx]) => {
  const a = window.sailsim.app, s = a.world.boat, crew = a.run.crew, st = crew.station(id);
  const c = Math.cos(s.heading), sn = Math.sin(s.heading);
  const p = { x: s.pos.x + c * st.pos.x - sn * st.pos.y + dx, y: s.pos.y + sn * st.pos.x + c * st.pos.y };
  let best = null, bd = 1e9;
  for (const q of crew.geo.cleats) { const d = Math.hypot(q.pos.x - p.x, q.pos.y - p.y); if (d < bd) { bd = d; best = q.pos; } }
  return a.renderer.camera.worldToScreen(best);
}, [id, dx]);
await page.keyboard.press('1');
await sleep(500);
let c = await cleatFor('bowS', 2.5);
await page.mouse.click(c.x, c.y);
await sleep(900);
await page.keyboard.press('2');
await sleep(500);
c = await cleatFor('sternS', -2.5);
await page.mouse.click(c.x, c.y);
await sleep(5500);
await caption('Haul in the slack: lines stretch, show load, and can part');
for (const n of [0, 1]) {
  await page.evaluate((n) => { const a = window.sailsim.app; a.run.selectedLine = a.world.lines.lines[n]?.id ?? null; }, n);
  await page.keyboard.down('['); await sleep(900); await page.keyboard.up('[');
}
await caption('Secured neatly: scored on time, contacts and crew work');
const won = await page.waitForSelector('.gameover.success', { state: 'visible', timeout: 25000 }).then(() => true).catch(() => false);
console.log('lines scene finished:', won);
await sleep(4000);

// ── 6. Collisions ──
await page.evaluate(() => window.sailsim.app.notices.hideCrash());
await start({ boatId: 'yacht32', mapId: 'river-pier-alongside', mode: 'precision' });
await page.evaluate(() => {
  const a = window.sailsim.app, s = a.world.boat;
  s.pos.x = 8; s.pos.y = 42.6; s.heading = Math.PI; s.u = 1.8;
  a.renderer.camera.targetZoom = 12;
  a.renderer.camera.snapTo(s);
});
await caption('Hit something too hard and the run is over');
const crashed = await page.waitForSelector('.gameover:not(.success)', { state: 'visible', timeout: 15000 }).then(() => true).catch(() => false);
console.log('crash scene finished:', crashed);
await sleep(3000);
await caption('');

recording = false;
await cdp.send('Page.stopScreencast');
await ctx.close();
await browser.close();
// ffmpeg concat list with per-frame durations (variable frame rate input).
let list = '';
for (let i = 0; i < frames.length; i++) {
  const d = i + 1 < frames.length ? frames[i + 1].ts - frames[i].ts : 0.04;
  list += `file '${frames[i].file.replace(/\\/g, '/')}'\nduration ${Math.max(0.001, d).toFixed(4)}\n`;
}
list += `file '${frames[frames.length - 1].file.replace(/\\/g, '/')}'\n`;
writeFileSync(join(out, 'frames.txt'), list);
console.log(`${frames.length} frames over ${(frames.at(-1).ts - frames[0].ts).toFixed(1)} s`);
