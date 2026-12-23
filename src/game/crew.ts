// Crew and line handling for the "Lines" game mode (PLAN.md §3.11, §5.4).
// Crew walk the deck to a cleat, step ashore with a line when the gap is small
// and the boat slow, throw a line to crew already ashore, or pick up a mooring
// buoy with the boat hook, lasso a pile from the deck, or carry a line along
// the deck to lead it from another station (an aft spring taken ashore from the
// bow). Lines are made fast on shore cleats/bollards and
// become physics lines (src/physics/lines.ts). Pure: no DOM, no randomness.

import type { Vec2 } from '../core/math';
import { KNOT, wrapAngle } from '../core/math';
import type { BoatConfig, BoatState, MapData, Polygon } from '../core/types';
import { centroid, pointInPolygon, signedArea } from '../maps/geometry';
import type { LineState, MooringLine } from '../physics/lines';
import { addLine, boatPointVelocity, boatPointWorld, lineSpan, lineTension, MIN_LINE_LENGTH, removeLine } from '../physics/lines';

/** Max gap from a deck cleat to the pontoon/quay edge to step ashore, m. */
export const STEP_REACH = 1.2;
/** Max speed over ground of the crew's spot on deck to step ashore safely, m/s. */
export const STEP_SPEED = 1.0 * KNOT;
/** Boat hook reach from a bow cleat to a buoy, m. */
export const HOOK_REACH = 2.2;
/** Max speed of the bow over ground for a buoy pick-up, m/s. */
export const HOOK_SPEED = 1.2 * KNOT;
/** Seconds the pick-up takes; the buoy must still be in reach at the end. */
export const HOOK_TIME = 1.2;
/** How far crew can throw a lasso over a pile, m (deck to pile surface). */
export const LASSO_REACH = 3;
/** Max speed of the crew's spot on deck over ground for a lasso throw, m/s. */
export const LASSO_SPEED = 1.5 * KNOT;
/** Seconds the throw takes; the pile must still be in reach at the end. */
export const LASSO_TIME = 1.5;
/** How far crew can throw a coiled line to someone ashore, m. */
export const THROW_REACH = 8;
export const DECK_WALK_SPEED = 0.8;
export const SHORE_WALK_SPEED = 1.3;
export const JUMP_TIME = 0.8;
export const THROW_TIME = 1.0;
export const MAKE_FAST_TIME = 1.5;
/** Pull one crew member can put on a line by hand, N. */
export const HAUL_FORCE = 450;
export const HAUL_RATE = 0.35;
export const EASE_RATE = 0.6;
/** Furthest a crew member walks along the shore with a line, m. */
export const MAX_SHORE_WALK = 25;
/** Slack left when a line is made fast, m. */
export const MAKE_FAST_SLACK = 0.3;

/** Crew step off the rail up to this far fore or aft of their cleat (fraction of LOA): the foredeck hand goes to the shrouds. */
export const RAIL_SPAN = 0.25;

export const lineLengthAvailable = (cfg: BoatConfig): number => Math.max(12, 1.6 * cfg.loa);

// ───────────────────────── Shore points ─────────────────────────

export interface ShoreCleat {
  pos: Vec2;
  kind: 'bollard' | 'cleat';
}

export interface ShoreGeometry {
  structures: Polygon[];
  cleats: ShoreCleat[];
  buoys: Vec2[];
  /** Piles a line can be lassoed onto. */
  piles: { pos: Vec2; radius: number }[];
}

/** Bollards from the map plus cleats/rings every ~4 m on pontoons and ~6 m on quays. */
export function shoreGeometry(map: MapData): ShoreGeometry {
  const cleats: ShoreCleat[] = map.bollards.map((p) => ({ pos: { ...p }, kind: 'bollard' }));
  const near = (p: Vec2) => cleats.some((c) => Math.hypot(c.pos.x - p.x, c.pos.y - p.y) < 1.5);
  const solid = [...map.land, ...map.quays, ...map.pontoons];
  /** Only edges that face open water get cleats. */
  const facesWater = (o: Vec2) => !solid.some((poly) => pointInPolygon(o, poly));
  const sample = (poly: Polygon, spacing: number) => {
    const ccw = signedArea(poly) > 0;
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i]!, b = poly[(i + 1) % poly.length]!;
      const L = Math.hypot(b.x - a.x, b.y - a.y);
      if (L < 1.5 || L > 600) continue;
      const tx = (b.x - a.x) / L, ty = (b.y - a.y) / L;
      // Inward normal: left of the edge for a CCW polygon.
      const nx = ccw ? -ty : ty, ny = ccw ? tx : -tx;
      const n = Math.max(1, Math.round(L / spacing));
      for (let k = 0; k < n; k++) {
        const s = ((k + 0.5) / n) * L;
        const p = { x: a.x + tx * s + nx * 0.25, y: a.y + ty * s + ny * 0.25 };
        const out = { x: a.x + tx * s - nx * 1.0, y: a.y + ty * s - ny * 1.0 };
        if (facesWater(out) && !near(p)) cleats.push({ pos: p, kind: 'cleat' });
      }
    }
  };
  for (const p of map.pontoons) sample(p, 4);
  for (const q of map.quays) sample(q, 6);
  return {
    structures: [...map.quays, ...map.pontoons], cleats, buoys: (map.buoys ?? []).map((b) => ({ ...b.pos })),
    piles: map.piles.map((p) => ({ pos: { ...p.pos }, radius: p.radius })),
  };
}

function closestOnSegment(p: Vec2, a: Vec2, b: Vec2): Vec2 {
  const dx = b.x - a.x, dy = b.y - a.y;
  const L2 = dx * dx + dy * dy;
  const t = L2 > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / L2)) : 0;
  return { x: a.x + t * dx, y: a.y + t * dy };
}

/** Nearest point on any structure (0 gap if p is over one), with an inland landing spot. */
export function nearestShore(p: Vec2, geo: ShoreGeometry): { gap: number; landing: Vec2 } | null {
  let best: { gap: number; landing: Vec2 } | null = null;
  for (const poly of geo.structures) {
    if (pointInPolygon(p, poly)) return { gap: 0, landing: { ...p } };
    for (let i = 0; i < poly.length; i++) {
      const q = closestOnSegment(p, poly[i]!, poly[(i + 1) % poly.length]!);
      const d = Math.hypot(q.x - p.x, q.y - p.y);
      if (!best || d < best.gap) {
        // Land 0.4 m inside the edge.
        const ux = (q.x - p.x) / (d || 1), uy = (q.y - p.y) / (d || 1);
        best = { gap: d, landing: { x: q.x + ux * 0.4, y: q.y + uy * 0.4 } };
      }
    }
  }
  return best;
}

// ───────────────────────── Crew ─────────────────────────

export interface Station {
  id: string;
  pos: Vec2;
  label: string;
}

const STATION_LABEL: Record<string, string> = {
  bowP: 'bow (port)', bowS: 'bow (stbd)', midP: 'midships (port)', midS: 'midships (stbd)',
  sternP: 'stern (port)', sternS: 'stern (stbd)', cockpit: 'cockpit',
};

export function deckStations(cfg: BoatConfig): Station[] {
  return [
    ...cfg.cleats.map((c) => ({ id: c.id, pos: c.pos, label: STATION_LABEL[c.id] ?? c.id })),
    { id: 'cockpit', pos: { x: -0.3 * cfg.loa, y: 0 }, label: 'cockpit' },
  ];
}

type Task =
  | { kind: 'deckWalk'; to: string }
  | { kind: 'jump'; left: number; landing: Vec2; carry: string | null; then: number | null }
  | { kind: 'shoreWalk'; to: Vec2; carry: string | null; then: number | null }
  | { kind: 'makeFast'; left: number; carry: string; cleat: number }
  | { kind: 'throw'; left: number; carry: string; from: Vec2; catcher: number; cleat: number }
  | { kind: 'hook'; left: number; buoy: number; cleat: string }
  | { kind: 'lasso'; left: number; pile: number; carry: string; from: Vec2 }
  | { kind: 'board'; left: number; station: string };

export interface CrewMember {
  id: number;
  aboard: boolean;
  /** Body-frame position when aboard, world position when ashore. */
  pos: Vec2;
  /** Deck station the crew member stands at (aboard and idle at a cleat). */
  station: string | null;
  task: Task | null;
  /** Line held ready (cleat id) while ashore waiting to make fast. */
  holding: string | null;
  /** Aboard: the deck cleat whose line they carry along the deck (led from that cleat). */
  lead: string | null;
}

export interface CrewMessage {
  text: string;
  level: 'info' | 'warn';
}

export interface ActionResult {
  ok: boolean;
  text: string;
}

const fail = (text: string): ActionResult => ({ ok: false, text });
const ok = (text: string): ActionResult => ({ ok: true, text });
const dist = (a: Vec2, b: Vec2): number => Math.hypot(a.x - b.x, a.y - b.y);

export class Crew {
  readonly members: CrewMember[] = [];
  readonly stations: Station[];
  readonly messages: CrewMessage[] = [];

  constructor(
    readonly cfg: BoatConfig,
    readonly geo: ShoreGeometry,
    readonly lines: LineState,
  ) {
    this.stations = deckStations(cfg);
    const n = cfg.crew ?? 2;
    const cockpit = this.station('cockpit')!.pos;
    for (let i = 0; i < n; i++) {
      this.members.push({ id: i, aboard: true, pos: { x: cockpit.x + 0.3 * (i % 2), y: (i - (n - 1) / 2) * 0.5 }, station: 'cockpit', task: null, holding: null, lead: null });
    }
  }

  station(id: string): Station | undefined {
    return this.stations.find((s) => s.id === id);
  }

  /**
   * Gap from the deck at a station to the nearest pontoon/quay: crew step from
   * the rail near the cleat (hull outline within ±RAIL_SPAN·LOA fore and aft),
   * not from the cleat itself, which on the foredeck sits near the centreline.
   */
  shoreFrom(s: BoatState, stationPos: Vec2): { gap: number; landing: Vec2 } | null {
    let best = nearestShore(boatPointWorld(s, stationPos), this.geo);
    for (const v of this.cfg.outline) {
      if (Math.abs(v.x - stationPos.x) > RAIL_SPAN * this.cfg.loa) continue;
      const sh = nearestShore(boatPointWorld(s, v), this.geo);
      if (sh && (!best || sh.gap < best.gap)) best = sh;
    }
    return best;
  }

  /** World position of a crew member. */
  worldPos(s: BoatState, m: CrewMember): Vec2 {
    return m.aboard ? boatPointWorld(s, m.pos) : m.pos;
  }

  busy(m: CrewMember): boolean {
    return m.task !== null;
  }

  /** Lines currently attached to a cleat. */
  lineAt(cleatId: string): MooringLine | undefined {
    return this.lines.lines.find((l) => l.cleatId === cleatId);
  }

  /** The cleat's line is made fast, carried by a crew member, or on its way ashore. */
  lineInUse(cleatId: string, except?: CrewMember): boolean {
    if (this.lineAt(cleatId)) return true;
    return this.members.some((m) => {
      if (m === except) return false;
      const t = m.task;
      return m.holding === cleatId || m.lead === cleatId || (!!t && 'carry' in t && t.carry === cleatId) || (t?.kind === 'hook' && t.cleat === cleatId);
    });
  }

  // ── Player commands ──

  /** Walk along the deck to a station (aboard), or step back aboard (ashore). */
  goToStation(s: BoatState, id: number, stationId: string): ActionResult {
    const m = this.members[id];
    const st = this.station(stationId);
    if (!m || !st) return fail('No such crew member or station.');
    if (m.task && m.task.kind !== 'deckWalk' && m.task.kind !== 'shoreWalk') return fail(`Crew ${id + 1} is busy.`);
    if (m.aboard) {
      // Click their own cleat: pick up its line to carry along the deck, or put it down.
      if (!m.task && m.station === stationId) return this.toggleLead(m, st);
      m.task = { kind: 'deckWalk', to: stationId };
      m.station = null;
      const lead = m.lead ? this.station(m.lead) : undefined;
      return ok(lead ? `Crew ${id + 1} → ${st.label}, leading the ${lead.label} line.` : `Crew ${id + 1} → ${st.label}.`);
    }
    // Ashore: step back aboard at that station if the gap allows.
    const sh = this.shoreFrom(s, st.pos);
    if (!sh || sh.gap > STEP_REACH) return fail(`${st.label} is ${sh ? sh.gap.toFixed(1) : '?'} m from the pontoon: too far to step aboard.`);
    if (dist(m.pos, sh.landing) > 0.5) {
      m.task = { kind: 'shoreWalk', to: sh.landing, carry: null, then: null };
      this.pendingBoard.set(id, stationId);
      return ok(`Crew ${id + 1} walks to step aboard at the ${st.label}.`);
    }
    m.task = { kind: 'board', left: JUMP_TIME, station: stationId };
    return ok(`Crew ${id + 1} steps aboard.`);
  }

  private pendingBoard = new Map<number, string>();

  private toggleLead(m: CrewMember, st: Station): ActionResult {
    if (m.lead) {
      const was = this.station(m.lead)!;
      m.lead = null;
      return ok(`Crew ${m.id + 1} puts down the ${was.label} line.`);
    }
    if (st.id === 'cockpit') return fail('No cleat in the cockpit: send them to a bow, midships or stern cleat.');
    if (this.lineInUse(st.id)) return fail(`The ${st.label} line is already out.`);
    m.lead = st.id;
    return ok(`Crew ${m.id + 1} picks up the ${st.label} line: send them along the deck to lead it from another station.`);
  }

  /** The deck cleat whose line a crew member would use: the one they carry, else the one they stand at. */
  private lineSource(m: CrewMember): Station | undefined {
    const id = m.lead ?? m.station;
    return id && id !== 'cockpit' ? this.station(id) : undefined;
  }

  /**
   * Use shore cleat `cleatIdx`: step ashore with the line from the crew's deck
   * cleat, throw that line to crew already ashore, or (ashore) walk there.
   */
  useShoreCleat(s: BoatState, id: number, cleatIdx: number): ActionResult {
    const m = this.members[id];
    const sc = this.geo.cleats[cleatIdx];
    if (!m || !sc) return fail('Nothing there.');
    if (m.task) return fail(`Crew ${id + 1} is busy.`);
    const avail = lineLengthAvailable(this.cfg);
    if (!m.aboard) {
      if (dist(m.pos, sc.pos) > MAX_SHORE_WALK) return fail('Too far to walk.');
      m.task = { kind: 'shoreWalk', to: sc.pos, carry: m.holding, then: m.holding ? cleatIdx : null };
      m.holding = null;
      return ok(m.task.carry ? `Crew ${id + 1} takes the line to the ${sc.kind}.` : `Crew ${id + 1} walks to the ${sc.kind}.`);
    }
    const st = m.station ? this.station(m.station) : undefined;
    const src = this.lineSource(m);
    if (!st || !src) return fail(`Send crew ${id + 1} to a cleat first (bow, midships or stern).`);
    if (this.lineInUse(src.id, m)) return fail(`The ${src.label} line is already out.`);
    const p = boatPointWorld(s, st.pos);
    const span = dist(boatPointWorld(s, src.pos), sc.pos);
    if (span > avail) return fail(`Line too short: ${span.toFixed(0)} m from the ${src.label} cleat to that ${sc.kind}, ${avail.toFixed(0)} m of line.`);

    // Someone ashore within throwing range? Throw it to them.
    const catcher = this.members.find((c) => !c.aboard && !c.task && !c.holding && dist(c.pos, p) <= THROW_REACH);
    if (catcher) {
      m.task = { kind: 'throw', left: THROW_TIME, carry: src.id, from: { ...st.pos }, catcher: catcher.id, cleat: cleatIdx };
      m.lead = null;
      return ok(`Crew ${id + 1} throws the ${src.label} line to crew ${catcher.id + 1}.`);
    }

    const sh = this.shoreFrom(s, st.pos);
    if (!sh || sh.gap > STEP_REACH) {
      const ashore = this.members.find((c) => !c.aboard);
      const extra = !ashore ? ''
        : ashore.task || ashore.holding ? ` Crew ${ashore.id + 1} ashore is busy: wait for them.`
        : ` Crew ${ashore.id + 1} ashore is out of throwing range (${THROW_REACH} m): send them closer.`;
      return fail(`Too far to step ashore from the ${st.label}: ${sh ? sh.gap.toFixed(1) : '?'} m gap (max ${STEP_REACH} m).${extra}`);
    }
    const v = boatPointVelocity(s, st.pos);
    const sp = Math.hypot(v.x, v.y);
    if (sp > STEP_SPEED) return fail(`Too fast to step off safely: ${(sp / KNOT).toFixed(1)} kn at the ${st.label} (max ${(STEP_SPEED / KNOT).toFixed(1)} kn).`);
    if (dist(sh.landing, sc.pos) > MAX_SHORE_WALK) return fail('That one is too far along the pontoon.');
    m.task = { kind: 'jump', left: JUMP_TIME, landing: sh.landing, carry: src.id, then: cleatIdx };
    m.station = null;
    m.lead = null;
    return ok(`Crew ${id + 1} steps ashore with the ${src.label} line.`);
  }

  /** Throw a lasso over a pile with the line from the crew's cleat (or the line they carry). */
  lassoPile(s: BoatState, id: number, pileIdx: number): ActionResult {
    const m = this.members[id];
    const pile = this.geo.piles[pileIdx];
    if (!m || !pile) return fail('Nothing there.');
    if (m.task) return fail(`Crew ${id + 1} is busy.`);
    if (!m.aboard) return fail(`Crew ${id + 1} is ashore.`);
    const st = m.station ? this.station(m.station) : undefined;
    const src = this.lineSource(m);
    if (!st || !src) return fail(`Send crew ${id + 1} to a cleat first (bow, midships or stern).`);
    if (this.lineInUse(src.id, m)) return fail(`The ${src.label} line is already out.`);
    const gap = dist(boatPointWorld(s, st.pos), pile.pos) - pile.radius;
    if (gap > LASSO_REACH) return fail(`Pile out of reach: ${gap.toFixed(1)} m from the ${st.label} (lasso reaches ${LASSO_REACH} m).`);
    const span = dist(boatPointWorld(s, src.pos), pile.pos);
    const avail = lineLengthAvailable(this.cfg);
    if (span > avail) return fail(`Line too short: ${span.toFixed(0)} m from the ${src.label} cleat, ${avail.toFixed(0)} m of line.`);
    const v = boatPointVelocity(s, st.pos);
    const sp = Math.hypot(v.x, v.y);
    if (sp > LASSO_SPEED) return fail(`Too fast to lasso: ${(sp / KNOT).toFixed(1)} kn at the ${st.label} (max ${(LASSO_SPEED / KNOT).toFixed(1)} kn).`);
    m.task = { kind: 'lasso', left: LASSO_TIME, pile: pileIdx, carry: src.id, from: { ...st.pos } };
    m.lead = null;
    return ok(`Crew ${id + 1} throws the ${src.label} line over the pile…`);
  }

  /** Pick up a mooring buoy with the boat hook from a bow cleat. */
  hookBuoy(s: BoatState, id: number, buoyIdx: number): ActionResult {
    const m = this.members[id];
    const b = this.geo.buoys[buoyIdx];
    if (!m || !b) return fail('Nothing there.');
    if (m.task) return fail(`Crew ${id + 1} is busy.`);
    if (!m.aboard) return fail(`Crew ${id + 1} is ashore.`);
    const st = m.station ? this.station(m.station) : undefined;
    if (!st || st.pos.x < 0.25 * this.cfg.loa) return fail(`Send crew ${id + 1} to the bow with the boat hook first.`);
    if (this.lineInUse(st.id)) return fail(`The ${st.label} line is already out.`);
    const p = boatPointWorld(s, st.pos);
    const d = dist(p, b);
    if (d > HOOK_REACH) return fail(`Buoy out of reach: ${d.toFixed(1)} m from the bow (boat hook reaches ${HOOK_REACH} m).`);
    const v = boatPointVelocity(s, st.pos);
    const sp = Math.hypot(v.x, v.y);
    if (sp > HOOK_SPEED) return fail(`Bow moving too fast to hook it: ${(sp / KNOT).toFixed(1)} kn (max ${(HOOK_SPEED / KNOT).toFixed(1)} kn).`);
    m.task = { kind: 'hook', left: HOOK_TIME, buoy: buoyIdx, cleat: st.id };
    return ok(`Crew ${id + 1} reaches for the buoy…`);
  }

  /** Haul in (dir < 0) or ease (dir > 0) a line for dt seconds. Hauling needs crew at either end. */
  adjustLine(s: BoatState, lineId: number, dir: number, dt: number): string | null {
    const l = this.lines.lines.find((x) => x.id === lineId);
    if (!l) return null;
    if (dir > 0) {
      l.length = Math.min(lineLengthAvailable(this.cfg), l.length + EASE_RATE * dt);
      return null;
    }
    const haulers = this.members.filter((m) => !m.task && ((m.aboard && m.station === l.cleatId) || (!m.aboard && dist(m.pos, l.anchor) < 1.5))).length;
    if (haulers === 0) return `Nobody at the ${this.station(l.cleatId)?.label ?? l.cleatId} cleat to haul that line.`;
    // Take up slack freely; against load only while the pull exceeds the tension.
    const slack = l.length - lineSpan(s, l);
    if (slack > 0.05 || lineTension(s, this.cfg, l) < haulers * HAUL_FORCE) {
      l.length = Math.max(MIN_LINE_LENGTH, l.length - HAUL_RATE * dt);
      return null;
    }
    return 'Too much load to haul by hand: use the engine to bring her in.';
  }

  letGo(lineId: number): void {
    removeLine(this.lines, lineId);
  }

  // ── Simulation ──

  update(s: BoatState, dt: number): void {
    for (const m of this.members) {
      const t = m.task;
      if (!t) continue;
      switch (t.kind) {
        case 'deckWalk': {
          const st = this.station(t.to)!;
          if (this.walk(m, st.pos, DECK_WALK_SPEED * dt)) {
            m.task = null;
            m.station = st.id;
          }
          break;
        }
        case 'jump':
          t.left -= dt;
          if (t.left <= 0) {
            m.aboard = false;
            m.station = null;
            m.pos = { ...t.landing };
            m.task = t.then !== null && t.carry ? { kind: 'shoreWalk', to: this.geo.cleats[t.then]!.pos, carry: t.carry, then: t.then } : null;
            if (!m.task) m.holding = t.carry;
          }
          break;
        case 'shoreWalk':
          if (this.walk(m, t.to, SHORE_WALK_SPEED * dt)) {
            m.task = null;
            if (t.carry && t.then !== null) m.task = { kind: 'makeFast', left: MAKE_FAST_TIME, carry: t.carry, cleat: t.then };
            else if (t.carry) m.holding = t.carry;
            const board = this.pendingBoard.get(m.id);
            if (board && !m.task) {
              this.pendingBoard.delete(m.id);
              m.task = { kind: 'board', left: JUMP_TIME, station: board };
            }
          }
          break;
        case 'makeFast':
          t.left -= dt;
          if (t.left <= 0) {
            m.task = null;
            this.makeFast(s, m, t.carry, t.cleat);
          }
          break;
        case 'throw':
          t.left -= dt;
          if (t.left <= 0) {
            m.task = null;
            const c = this.members[t.catcher]!;
            const st = this.station(t.carry)!;
            if (c.aboard || c.task || dist(c.pos, boatPointWorld(s, t.from)) > THROW_REACH) {
              this.say(`The ${st.label} line fell in the water: crew ${c.id + 1} was out of reach. Try again.`, 'warn');
              this.recover(m, t.carry);
            } else {
              c.task = { kind: 'shoreWalk', to: this.geo.cleats[t.cleat]!.pos, carry: t.carry, then: t.cleat };
              this.say(`Crew ${c.id + 1} caught the ${st.label} line.`, 'info');
            }
          }
          break;
        case 'hook': {
          t.left -= dt;
          if (t.left > 0) break;
          m.task = null;
          const st = this.station(t.cleat)!;
          const b = this.geo.buoys[t.buoy]!;
          const d = dist(boatPointWorld(s, st.pos), b);
          if (d > HOOK_REACH + 0.4) {
            this.say(`Missed the buoy: it drifted out of reach (${d.toFixed(1)} m).`, 'warn');
          } else {
            addLine(this.lines, { cleatId: st.id, boatPoint: st.pos, anchor: { ...b }, anchorLabel: 'buoy', length: d + 0.5 });
            this.say(`Buoy picked up: line from the ${st.label} made fast.`, 'info');
          }
          break;
        }
        case 'lasso': {
          t.left -= dt;
          if (t.left > 0) break;
          m.task = null;
          const st = this.station(t.carry)!;
          const pile = this.geo.piles[t.pile]!;
          const gap = dist(boatPointWorld(s, t.from), pile.pos) - pile.radius;
          const span = dist(boatPointWorld(s, st.pos), pile.pos);
          if (gap > LASSO_REACH + 0.5 || span > lineLengthAvailable(this.cfg)) {
            this.say(`Missed the pile: it was out of reach by the time the loop landed (${gap.toFixed(1)} m).`, 'warn');
            this.recover(m, t.carry);
          } else if (this.lineAt(t.carry)) {
            this.recover(m, t.carry);
          } else {
            addLine(this.lines, { cleatId: t.carry, boatPoint: st.pos, anchor: { ...pile.pos }, anchorLabel: 'pile', length: span + MAKE_FAST_SLACK });
            this.say(`${st.label[0]!.toUpperCase()}${st.label.slice(1)} line lassoed onto the pile.`, 'info');
          }
          break;
        }
        case 'board':
          t.left -= dt;
          if (t.left <= 0) {
            const st = this.station(t.station)!;
            const sh = this.shoreFrom(s, st.pos);
            m.task = null;
            if (!sh || sh.gap > STEP_REACH + 0.3) {
              this.say(`Crew ${m.id + 1} could not step aboard: the boat moved away.`, 'warn');
            } else {
              m.aboard = true;
              m.pos = { ...st.pos };
              m.station = st.id;
            }
          }
          break;
      }
    }
  }

  private makeFast(s: BoatState, m: CrewMember, cleatId: string, idx: number): void {
    const st = this.station(cleatId)!;
    const sc = this.geo.cleats[idx]!;
    if (this.lineAt(cleatId)) return;
    const span = dist(boatPointWorld(s, st.pos), sc.pos);
    const avail = lineLengthAvailable(this.cfg);
    if (span > avail) {
      m.holding = cleatId;
      this.say(`Crew ${m.id + 1} can't reach the ${sc.kind}: the ${st.label} line is too short (${span.toFixed(0)} m). Bring the boat closer.`, 'warn');
      return;
    }
    addLine(this.lines, { cleatId, boatPoint: st.pos, anchor: { ...sc.pos }, anchorLabel: sc.kind, length: span + MAKE_FAST_SLACK });
    this.say(`${st.label[0]!.toUpperCase()}${st.label.slice(1)} line made fast on the ${sc.kind}.`, 'info');
  }

  /** A throw failed: the crew member gathers the line back in (still carrying it if it was led from elsewhere). */
  private recover(m: CrewMember, cleatId: string): void {
    if (m.aboard && m.station !== cleatId && !this.lineInUse(cleatId, m)) m.lead = cleatId;
  }

  /** Move toward target; returns true on arrival. */
  private walk(m: CrewMember, to: Vec2, step: number): boolean {
    const d = dist(m.pos, to);
    if (d <= step) {
      m.pos = { ...to };
      return true;
    }
    m.pos = { x: m.pos.x + ((to.x - m.pos.x) / d) * step, y: m.pos.y + ((to.y - m.pos.y) / d) * step };
    return false;
  }

  private say(text: string, level: 'info' | 'warn'): void {
    this.messages.push({ text, level });
  }
}

// ───────────────────────── Objective ─────────────────────────

export const SECURED_SOG = 0.3 * KNOT;
export const SECURED_YAW = (2 * Math.PI) / 180;
export const SECURED_HOLD = 5;
/** A line counts as working when it carries this load (N)… */
export const WORKING_LOAD = 50;
/** …or its slack is at most this (m). */
export const MAX_WORKING_SLACK = 0.3;
/** Fraction of the hull outline that must lie inside the berth zone. */
export const IN_BERTH_FRACTION = 0.95;
/** Max hull-to-structure gap to count as alongside when the map has no target berth, m. */
export const ALONGSIDE_GAP = 1.0;
/** Line load (N) that shows the boat is lying to the buoy rather than sitting next to it. */
export const BUOY_LOAD = 30;

export interface SecureItem {
  ok: boolean;
  text: string;
}

export interface SecureStatus {
  title: string;
  items: SecureItem[];
  held: number;
  done: boolean;
  /** Show the checklist (boat near the berth or a line attached). */
  active: boolean;
}

/** Buoy that belongs to a buoy berth: the nearest buoy to the berth zone. */
export function berthBuoy(map: MapData, geo: ShoreGeometry): number {
  const b = map.berths.find((x) => x.id === map.targetBerthId);
  if (!b || b.kind !== 'buoy' || geo.buoys.length === 0) return -1;
  const c = centroid(b.zone);
  let best = -1, bd = Infinity;
  geo.buoys.forEach((p, i) => {
    const d = dist(p, c);
    if (d < bd) { bd = d; best = i; }
  });
  return best;
}

/**
 * Secured when, for a pontoon/quay berth, the boat lies in the berth with a
 * line from the forward half and one from the aft half; for a buoy berth, with
 * a line on the target buoy. Stopped for SECURED_HOLD seconds.
 */
export class LinesObjective {
  private held = 0;
  done = false;
  doneAt = 0;
  private readonly buoy: number;
  /** The buoy line has taken the boat's weight at least once (she's lying to it). */
  private buoyLoaded = false;

  constructor(
    private readonly map: MapData,
    private readonly geo: ShoreGeometry,
  ) {
    this.buoy = berthBuoy(map, geo);
  }

  update(s: BoatState, cfg: BoatConfig, lines: LineState, t: number, dt: number): SecureStatus {
    const berth = this.map.berths.find((b) => b.id === this.map.targetBerthId);
    const sog = Math.hypot(s.u, s.v);
    const stopped = sog <= SECURED_SOG && Math.abs(s.r) <= SECURED_YAW;
    const items: SecureItem[] = [];
    let all = false;
    let active = lines.lines.length > 0;
    if (berth && this.buoy >= 0) {
      const b = this.geo.buoys[this.buoy]!;
      const line = lines.lines.find((l) => dist(l.anchor, b) < 0.5);
      if (!line) this.buoyLoaded = false;
      else if (line.tension > BUOY_LOAD) this.buoyLoaded = true;
      items.push({ ok: !!line, text: line ? 'on the buoy' : 'pick up the buoy (crew at the bow, click it)' });
      if (line) items.push({ ok: this.buoyLoaded, text: this.buoyLoaded ? 'lying to the buoy' : 'drop back onto the line' });
      items.push({ ok: stopped, text: stopped ? 'lying quietly' : `settle: ${(sog / KNOT).toFixed(1)} kn` });
      all = !!line && this.buoyLoaded && stopped;
      active ||= dist(boatPointWorld(s, { x: cfg.loa / 2, y: 0 }), b) < 3 * cfg.loa;
    } else {
      // Fore and aft lines, each actually doing its job: loaded, or with the slack taken in.
      const working = (l: MooringLine) => l.tension > WORKING_LOAD || l.length - lineSpan(s, l) <= MAX_WORKING_SLACK;
      const lineItem = (forward: boolean): SecureItem => {
        const ls = lines.lines.filter((l) => (l.boatPoint.x >= 0) === forward);
        const name = forward ? 'bow line or forward spring' : 'stern line or aft spring';
        if (ls.length === 0) return { ok: false, text: name };
        if (ls.some(working)) return { ok: true, text: name };
        const l = ls[0]!;
        return { ok: false, text: `take in the slack on the ${STATION_LABEL[l.cleatId] ?? l.cleatId} line (${(l.length - lineSpan(s, l)).toFixed(1)} m)` };
      };
      const fwd = lineItem(true), aft = lineItem(false);
      const hull = cfg.outline.map((v) => boatPointWorld(s, v));
      if (berth) {
        const n = hull.filter((p) => pointInPolygon(p, berth.zone)).length;
        const frac = n / hull.length;
        const inBerth = frac >= IN_BERTH_FRACTION;
        const err = Math.abs(wrapAngle(s.heading - berth.heading));
        const straight = err <= berth.headingTolerance;
        items.push({ ok: inBerth, text: inBerth ? `hull inside berth ${berth.id}` : `hull inside berth ${berth.id} (${Math.round(frac * 100)}%)` });
        items.push({ ok: straight, text: straight ? 'lying straight' : `straighten up: ${Math.round((err * 180) / Math.PI)}° off (max ${Math.round((berth.headingTolerance * 180) / Math.PI)}°)` });
        all = inBerth && straight;
        active ||= frac > 0;
      } else {
        // No target berth: lie alongside any pontoon or quay.
        const gap = Math.min(...hull.map((p) => nearestShore(p, this.geo)?.gap ?? Infinity));
        const alongside = gap <= ALONGSIDE_GAP;
        items.push({ ok: alongside, text: alongside ? 'alongside' : `come alongside: ${Number.isFinite(gap) ? gap.toFixed(1) : '?'} m off` });
        all = alongside;
        active ||= gap < 2 * cfg.loa;
      }
      items.push(fwd, aft);
      items.push({ ok: stopped, text: stopped ? 'stopped' : `stop: ${(sog / KNOT).toFixed(1)} kn` });
      all = all && fwd.ok && aft.ok && stopped;
    }
    if (!this.done) {
      this.held = all ? this.held + dt : 0;
      if (this.held >= SECURED_HOLD) {
        this.done = true;
        this.doneAt = t;
      }
    }
    return { title: berth ? `Secure in ${berth.id}` : 'Secure the boat', items, held: this.held, done: this.done, active };
  }
}
