// Closable keyboard-controls window (H or the "Keys" button). Shown on the first
// run, then remembered as dismissed. Owner: render-ui stream.

const SEEN_KEY = 'sailsim.helpSeen';

const HTML = `
  <div class="help-head"><b>Controls</b><button type="button" class="help-close" title="Close (H)">×</button></div>
  <table>
    <tr><th colspan="2">Helm</th></tr>
    <tr><td><kbd>W</kbd> <kbd>S</kbd></td><td>lever ahead / astern (stops at neutral)</td></tr>
    <tr><td><kbd>Space</kbd></td><td>lever to neutral</td></tr>
    <tr><td><kbd>T</kbd></td><td>auto-neutral: lever springs back when you let go (gentle kicks)</td></tr>
    <tr><td><kbd>A</kbd> <kbd>D</kbd></td><td>wheel to port / starboard</td></tr>
    <tr><td><kbd>R</kbd></td><td>wheel auto-centre</td></tr>
    <tr><td><kbd>Q</kbd> <kbd>E</kbd></td><td>bow thruster: bow to port / starboard</td></tr>
    <tr><td><kbd>Z</kbd> <kbd>C</kbd></td><td>stern thruster (if fitted)</td></tr>
    <tr><td><kbd>F</kbd></td><td>fenders out / in</td></tr>
    <tr><th colspan="2">Seeing your motion</th></tr>
    <tr><td>right-click</td><td>transit mark on a fixed object: the dashed bearing line from the bow, with a ghost of where it ran 4 s ago. Lines together = steady bearing. Right-click again to clear.</td></tr>
    <tr><th colspan="2">Lines mode</th></tr>
    <tr><td><kbd>1</kbd>–<kbd>4</kbd> / click</td><td>select a crew member</td></tr>
    <tr><td>click deck cleat</td><td>send them to the bow, midships or stern</td></tr>
    <tr><td>click shore cleat</td><td>step ashore with that line (gap ≤ 1.2 m, slow) or throw it to crew ashore</td></tr>
    <tr><td>click buoy</td><td>pick it up with the boat hook (crew at the bow, within 2.2 m)</td></tr>
    <tr><td>click pile</td><td>lasso it with the line from their cleat (within 3 m, under 1.5 kn)</td></tr>
    <tr><td>click selected crew</td><td>pick up (or put down) their cleat's line, then click another deck cleat to lead it from there: e.g. an aft spring taken ashore from the bow</td></tr>
    <tr><td>click a line</td><td>select it; hold <kbd>[</kbd> to haul in, <kbd>]</kbd> to ease, <kbd>Del</kbd> to let go</td></tr>
    <tr><th colspan="2">View</th></tr>
    <tr><td><kbd>V</kbd></td><td>camera: north-up / head-up (returns to follow after a pan)</td></tr>
    <tr><td>wheel, drag</td><td>zoom, pan &nbsp; <kbd>+</kbd> <kbd>−</kbd> zoom</td></tr>
    <tr><td><kbd>Tab</kbd> <kbd>P</kbd> <kbd>Esc</kbd></td><td>force overlay, pause, menu</td></tr>
    <tr><td><kbd>H</kbd></td><td>this window</td></tr>
  </table>`;

export class HelpWindow {
  private el: HTMLDivElement;

  constructor(parent: HTMLElement) {
    this.el = document.createElement('div');
    this.el.className = 'help';
    this.el.innerHTML = HTML;
    this.el.style.display = 'none';
    this.el.querySelector('.help-close')!.addEventListener('click', () => this.hide());
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'help-btn';
    btn.textContent = 'Keys (H)';
    btn.addEventListener('click', () => {
      this.toggle();
      btn.blur();
    });
    parent.append(this.el, btn);
  }

  get visible(): boolean {
    return this.el.style.display !== 'none';
  }

  /** Show once on first use. */
  showFirstTime(): void {
    let seen = false;
    try { seen = localStorage.getItem(SEEN_KEY) === '1'; } catch { /* private mode */ }
    if (!seen) this.show();
  }

  show(): void {
    this.el.style.display = 'block';
  }

  hide(): void {
    this.el.style.display = 'none';
    try { localStorage.setItem(SEEN_KEY, '1'); } catch { /* ignore */ }
  }

  toggle(): void {
    if (this.visible) this.hide();
    else this.show();
  }
}
