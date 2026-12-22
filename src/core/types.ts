// SHARED CONTRACTS. Every workstream codes against these types.
// Changing anything here affects other worktrees: keep changes additive
// (new optional fields), and land them on `main` in a small separate commit
// so other branches can rebase onto it. See CLAUDE.md.
//
// Units: SI everywhere (m, kg, s, N, N·m, rad). Body frame: +x forward, +y port.

import type { Vec2 } from './math';

// ───────────────────────── Controls (player intent) ─────────────────────────

export interface Controls {
  /** Wheel/tiller target, -1 (hard to starboard) .. +1 (hard to port). */
  wheel: number;
  /** Single-lever throttle, -1 full astern .. 0 neutral .. +1 full ahead. */
  lever: number;
  /** Bow thruster command, -1 (push bow to starboard) .. +1 (push bow to port). */
  bowThruster: number;
  /** Stern thruster command, same sign convention. */
  sternThruster: number;
}

export const neutralControls = (): Controls => ({ wheel: 0, lever: 0, bowThruster: 0, sternThruster: 0 });

// ───────────────────────── Boat state ─────────────────────────

export type Gear = 'ahead' | 'neutral' | 'astern';

/** Actuator state. Owned and updated by actuator models; read by force models. */
export interface Actuators {
  /** Actual rudder angle (rad), + = trailing edge to port (turns bow to port when moving ahead). */
  rudderAngle: number;
  gear: Gear;
  /** Seconds spent in neutral during a pending shift; propulsion model owns it. */
  gearTimer: number;
  /** Engine/shaft speed, rev/s (signed: + ahead, − astern). */
  shaftRps: number;
  /** Last computed propeller thrust (N, + ahead). Written by propulsion, read by rudder. */
  propThrust: number;
  /** Slipstream speed at the rudder (m/s, ≥ 0 when wash flows aft). Written by propulsion, read by rudder. */
  propWashSpeed: number;
  /** Actual bow/stern thruster output, -1..1 after spool-up. */
  bowThrust: number;
  sternThrust: number;
  /** Thruster motor temperature, 0 (cold) .. 1 (cut-out). */
  thrusterHeat: number;
  /** True while the thrusters are locked out by the thermal cut-out (latched until cooled). */
  thrusterCutOut?: boolean;
}

export interface BoatState {
  /** World position of the reference point (midships at waterline), m. */
  pos: Vec2;
  /** Heading ψ, rad, CCW from world +x. */
  heading: number;
  /** Body-frame ground velocities: surge u, sway v (m/s), yaw rate r (rad/s). */
  u: number;
  v: number;
  r: number;
  act: Actuators;
}

// ───────────────────────── Boat configuration (data) ─────────────────────────

export interface FoilConfig {
  /** Longitudinal position of the centre of pressure, body x (m). */
  x: number;
  /** Planform area, m². */
  area: number;
  /** Geometric aspect ratio (span²/area). */
  aspectRatio: number;
  /** Stall angle, rad. */
  stallAngle: number;
  /** Effective/geometric aspect-ratio multiplier from the hull acting as an end plate. Default 2 (keel), ~1.5 for a spade rudder. */
  endPlateFactor?: number;
  /** Profile (skin-friction + form) drag coefficient on planform area. Default 0.012. */
  profileDrag?: number;
}

export interface RudderConfig extends FoilConfig {
  /** Max deflection, rad. */
  maxAngle: number;
  /** Actuator slew rate, rad/s. */
  rate: number;
  /** Fraction of rudder area inside the prop slipstream, 0..1. */
  washFraction: number;
  /** Lift-slope multiplier when flow arrives from the trailing edge (astern), ~0.5. */
  reverseEffectiveness: number;
  /** Stall angle multiplier when flow arrives from the trailing edge (astern). Default 0.6. */
  reverseStallFactor?: number;
}

export interface EngineConfig {
  /** Max shaft speed, rev/s. */
  maxRps: number;
  /** Idle shaft speed in gear, rev/s. */
  idleRps: number;
  /** First-order RPM time constant, s. */
  rpmTau: number;
  /** Required time in neutral before a gear engages, s. */
  gearDelay: number;
  /** Gearbox refuses to disengage above this |shaft rps| (throttle drops to idle first). Default 1.3 × idleRps. */
  maxShiftRps?: number;
}

export interface PropellerConfig {
  /** Body x position (m), negative = aft. */
  x: number;
  diameter: number;
  /** 'right' = clockwise seen from astern when going ahead; RH kicks stern to port astern. */
  handedness: 'right' | 'left';
  drive: 'saildrive' | 'shaft';
  /** Thrust coefficient at J=0 ahead (K_T0); propulsion stream may replace with a table. */
  kt0: number;
  /** Astern thrust as fraction of ahead at equal |rps|. */
  asternEfficiency: number;
  /** Prop-walk lateral force as fraction of |thrust|, ahead and astern. */
  walkAhead: number;
  walkAstern: number;
  /** Speed (m/s) at which prop walk has dropped to half. */
  walkFadeSpeed: number;
  /** Taylor wake fraction w: V_a = u_r (1 − w). Default 0.15. */
  wakeFraction?: number;
  /** Advance ratio J at which K_T crosses zero (≈ pitch/diameter). Default 0.9. */
  ktZeroJ?: number;
}

export interface ThrusterConfig {
  /** Body x position, m. */
  x: number;
  /** Rated thrust, N. */
  maxThrust: number;
  proportional: boolean;
  /** Spool-up time constant, s. */
  spoolTau: number;
  /** Seconds of continuous full use before cut-out. */
  maxContinuous: number;
  /** Forward speed (m/s) at which thrust effectiveness reaches ~0. */
  fadeSpeed: number;
  /** Seconds to cool from cut-out (heat 1) to cold when idle. Default 2 × maxContinuous. */
  coolTime?: number;
}

export interface WindageConfig {
  /** Projected lateral (side) area, m². */
  sideArea: number;
  /** Projected frontal area, m². */
  frontArea: number;
  /** Body x of the windage centre of effort in beam wind, m (positive = forward of midships). */
  ceX: number;
  /** Lateral drag coefficient in pure beam wind (Blendermann C_DL). Default ~0.95. */
  cdLateral?: number;
  /** Longitudinal drag coefficient in head wind (C_DT). Default ~0.7. */
  cdFront?: number;
  /** How far the CE moves fore (head wind) / aft (stern wind) of ceX, as a fraction of LOA. Default ~0.18. */
  ceShift?: number;
}

/** Hull resistance / cross-flow tuning (PLAN.md §3.3). All optional; models supply defaults. */
export interface HullHydroConfig {
  /** Cross-flow drag coefficient C_D,cross for the strips. Default 1.0. */
  crossFlowCd?: number;
  /** Canoe-body wetted area, m². Default 2.6·sqrt(∇·LWL). */
  wettedArea?: number;
  /** ITTC-57 form factor (1 + k). Default 1.25. */
  formFactor?: number;
  /** Residuary (wave) resistance R_w = cw · W · Fn⁶, W = weight. Default 5. */
  waveCoeff?: number;
  /** Surge resistance multiplier going astern (transom first). Default 1.3. */
  asternFactor?: number;
  /** Speed (m/s) below which damping turns linear instead of quadratic, so creeping motion dies out. Default 0.03. */
  lowSpeedDamping?: number;
  /** Linear canoe-body yaw-damping derivative N_r′ (on ½ρL⁴U), negative. Default from Clarke (1982). */
  yawDampingNr?: number;
  /** Linear canoe-body sway-lift derivative Y_v′ (on ½ρL²U), negative. Default from Clarke (1982). */
  swayLiftYv?: number;
}

/** One longitudinal hull strip for strip theory. */
export interface HullStrip {
  /** Body x of strip centre, m. */
  x: number;
  /** Strip length, m. */
  dx: number;
  /** Local draft (canoe body + keel/skeg projection), m. */
  draft: number;
}

export interface BoatConfig {
  id: string;
  name: string;
  loa: number;
  lwl: number;
  beam: number;
  /** Displacement mass, kg. */
  mass: number;
  /** Yaw moment of inertia, kg·m². */
  inertiaZ: number;
  /** Added-mass coefficients as fractions of mass/inertia. */
  addedMass: { surge: number; sway: number; yaw: number };
  maxDraft: number;
  /** Hull outline in body frame (closed polygon, CCW), m. Used for rendering + collision. */
  outline: Vec2[];
  strips: HullStrip[];
  /** Hull resistance / cross-flow tuning. */
  hydro?: HullHydroConfig;
  keel: FoilConfig;
  rudder: RudderConfig;
  engine: EngineConfig;
  propeller: PropellerConfig;
  bowThruster?: ThrusterConfig;
  sternThruster?: ThrusterConfig;
  windage: WindageConfig;
  /** Line attachment points, body frame. */
  cleats: { id: string; pos: Vec2 }[];
  /** Default fender positions, body frame. */
  fenders: Vec2[];
  /** Crew available for line handling, excluding the helm. Default 2. */
  crew?: number;
  /** Dock-line axial stiffness EA (N per unit strain). Default 1.2e5 (12–14 mm nylon). */
  lineStiffness?: number;
  /** Dock-line breaking load, N. Default 30 kN. */
  lineBreakingLoad?: number;
}

// ───────────────────────── Environment ─────────────────────────

/** Wind and current fields. Implemented by the environment stream. */
export interface Environment {
  /** True wind velocity over ground at world point p, time t (m/s, vector the air moves toward). */
  windAt(p: Vec2, t: number): Vec2;
  /** Water current velocity over ground (m/s). */
  currentAt(p: Vec2, t: number): Vec2;
  /** Water depth (m). Infinity if unknown/deep. */
  depthAt(p: Vec2): number;
  /** Water density, kg/m³. */
  waterDensity: number;
  /** Advance internal stochastic state (gusts) by dt. Optional. */
  step?(dt: number): void;
  /**
   * Gust (strength > 0) and lull (strength < 0) patches at time t, for rendering.
   * If region is given, only patches overlapping it are returned. Optional.
   */
  gustPatches?(t: number, region?: { min: Vec2; max: Vec2 }): GustPatch[];
}

/** A travelling patch of stronger (gust) or weaker (lull) wind. Elliptical, long axis along `axis`. */
export interface GustPatch {
  /** Centre, world m. */
  pos: Vec2;
  /** Direction of the long axis (= direction the patch travels), rad CCW from +x. */
  axis: number;
  /** Gaussian 1/e radii along and across the axis, m. */
  radiusAlong: number;
  radiusCross: number;
  /** Relative wind-speed change at the centre right now, e.g. +0.25 = 25% stronger. */
  strength: number;
  /** Drift velocity over ground, m/s. */
  velocity: Vec2;
}

// ───────────────────────── Forces ─────────────────────────

/** Force and yaw moment in the BODY frame about the reference point. */
export interface BodyForce {
  fx: number;
  fy: number;
  n: number;
}

export interface ForceContribution extends BodyForce {
  /** For debug overlay, e.g. 'hull', 'keel', 'rudder', 'prop', 'propwalk', 'wind'. */
  label: string;
  /** Optional body-frame point of application (for drawing arrows). */
  at?: Vec2;
}

export interface SimContext {
  state: BoatState;
  cfg: BoatConfig;
  env: Environment;
  controls: Controls;
  /** Simulation time, s. */
  t: number;
}

/**
 * A pluggable piece of physics. The world calls, each fixed step:
 *   1. update(ctx, dt) on all models (actuators: rudder slew, engine, thrusters)
 *   2. forces(ctx) on all models, summed
 *   3. integrates the equations of motion.
 */
export interface PhysicsModel {
  id: string;
  update?(ctx: SimContext, dt: number): void;
  forces?(ctx: SimContext): ForceContribution[];
}

// ───────────────────────── Maps ─────────────────────────

export type Polygon = Vec2[];

export interface MooredBoat {
  /** Boat config id or generic hull type for rendering/collision. */
  hull: string;
  /** Uniform scale relative to the hull's base length. */
  scale: number;
  pos: Vec2;
  heading: number;
  color?: string;
  /** Hull length overall (m), excluding bowsprit/davits. If absent, renderers use `scale`. */
  loa?: number;
  /** Hull beam (m). */
  beam?: number;
  /** Protrusion beyond the stem (bowsprit, anchor roller), m. */
  bowsprit?: number;
  /** Protrusion beyond the transom (davits, dinghy, swim platform), m. */
  davits?: number;
}

export type BerthKind = 'alongside' | 'finger' | 'box' | 'tHead' | 'buoy';

export interface Berth {
  id: string;
  /** Target zone the boat must end up inside. */
  zone: Polygon;
  /** Required heading (rad), and tolerance. */
  heading: number;
  headingTolerance: number;
  /** Which side faces the pontoon/quay, if alongside. */
  side?: 'port' | 'starboard';
  occupied: boolean;
  kind?: BerthKind;
  /**
   * Usable berth length/width (m): the largest hull (LOA × beam) that fits in `zone`.
   * Convention used by the maps stream: `zone` is the full footprint the hull must lie inside.
   */
  length?: number;
  width?: number;
  /** Clear-water staging pose in front of the berth (start of the final manoeuvre). */
  approach?: { pos: Vec2; heading: number };
}

/** Declarative description of current; environment stream interprets it. */
export type CurrentSpec =
  /** velocity(t) = velocity · (1 + tidalAmplitude · sin(2π t / tidalPeriod + tidalPhase)); amplitude > 1 reverses (ebb/flood). */
  | { kind: 'uniform'; velocity: Vec2; tidalPeriod?: number; tidalAmplitude?: number; tidalPhase?: number }
  | { kind: 'river'; centreline: Vec2[]; halfWidth: number; maxSpeed: number; profileExponent?: number }
  | { kind: 'composite'; parts: CurrentSpec[] };

export interface WindSpec {
  /** Direction the wind comes FROM, rad (world frame, CCW from +x). */
  fromDirection: number;
  /** Mean speed, m/s. */
  speed: number;
  gustiness: number; // 0..1
  /** Polygons that shelter downwind (buildings, sheds). */
  shelters?: Polygon[];
  /** Typical height of the shelters, m (sets wake length ≈ 8–10 × height). Default 8. */
  shelterHeight?: number;
}

export interface MapData {
  id: string;
  name: string;
  seed?: number;
  /** World bounds, m. */
  bounds: { min: Vec2; max: Vec2 };
  land: Polygon[];
  quays: Polygon[];
  pontoons: Polygon[];
  piles: { pos: Vec2; radius: number }[];
  bollards: Vec2[];
  berths: Berth[];
  mooredBoats: MooredBoat[];
  current: CurrentSpec;
  wind: WindSpec;
  start: { pos: Vec2; heading: number; speed: number };
  targetBerthId?: string;
  timeLimit?: number;
  /** Mooring buoys (soft colliders / pick-up points). */
  buoys?: { pos: Vec2; radius: number }[];
  /** Player boat config id the scenario is designed for (e.g. 'yacht32'). */
  boatId?: string;
  /** Short scenario briefing for the UI. */
  description?: string;
}
