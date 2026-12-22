# MooringSim: Ship-Mooring Simulator Plan

A browser simulator for practising close-quarters handling and mooring of three sailing yachts (32 ft, 52 ft, 80 ft) under engine. It has realistic hydrodynamics, wind, current, prop walk, thrusters, line handling and procedurally generated harbours.

---

## 0. Decisions (2026-12-22)

- **2D top-down** for v1. 3D stays a stretch goal.
- **Prop handedness is random per run** (seeded) and **hidden from the player**. The skipper has to discover the prop-walk direction, as on an unfamiliar boat. The HUD and UI must never reveal it. The debug overlay may show it only when explicitly enabled (dev mode).
- **Realism first.** Defaults favour faithful physics over forgiveness. Use difficulty settings for forgiveness, not physics shortcuts.
- **Line handling comes later.** For v1, "moored" = stopped inside the berth zone with the correct heading.
- **Wind is directionally stable**: a steady mean direction with gusts (speed ±30%) and modest shifts (≤ ~±10–15°, slow). No large swings and never a reversal.

## 1. Goals and non-goals

**Goals**
- Physically grounded handling, so that skills learned in the sim carry over to a real boat: momentum, prop wash over the rudder, prop walk, weak steering in reverse, bow blowing off, current set.
- Three boats that feel clearly different: mass, inertia, engine response, steering speed, thrusters.
- Wind and current that vary in space and time: river piers, tidal marinas, gusts.
- Many maps: handmade scenarios and a seeded procedural generator (piers, marinas, fuel docks, buoys) with other moored boats.
- Clear feedback: force-vector overlay, flow visualisation, scoring and replay.

**Non-goals (v1)**
- Sailing under canvas. Sails stay furled and only add windage.
- Full 6-DOF seakeeping (waves, pitch, roll). Heel is ignored or only shown visually.
- Multiplayer.

---

## 2. Tech stack

| Concern | Choice | Why |
|---|---|---|
| Language | TypeScript (strict) | The physics code needs type safety. |
| Build/dev | Vite | Fast HMR, simple static deploy. |
| Rendering | Canvas 2D, top-down (v1). A three.js 3/4 view is a stretch goal. | Mooring is a plan-view task. 2D is cheap and readable. |
| UI/menus/HUD | Plain DOM + small Preact layer | Lightweight. |
| Tests | Vitest (headless physics) | The physics core is pure and deterministic. |
| Deploy | Static hosting (GitHub Pages / Netlify) | No backend needed. |

Rules:
- The physics core is **pure and framework-free**. It has no DOM, takes a seeded RNG, and runs at a fixed timestep, so it can be tested headless, replayed deterministically and moved into a Web Worker later if needed.
- Everything is in SI units internally (m, kg, s, N, rad). The UI converts to knots, feet and degrees.

---

## 3. Physics model

### 3.1 State and integration
- 3-DOF planar rigid body: position `(x, y)`, heading `ψ`, body-frame velocities `u` (surge), `v` (sway), `r` (yaw rate).
- Actuator states: rudder angle `δ`, gear (F/N/R), engine RPM, bow-thruster command, thruster temperature.
- Fixed timestep **120 Hz** with a render-interpolation accumulator. Semi-implicit Euler is enough for this; use RK4 if stiff spring forces from fenders or lines cause trouble. Sub-step contacts.
- Equations of motion with **added mass** (water carried along with the hull):
  ```
  (m + m_x) u̇ − (m + m_y) v r = X
  (m + m_y) v̇ + (m + m_x) u r = Y
  (I_z + J_z) ṙ             = N
  ```
  Typical values: `m_x ≈ 0.05–0.1 m`, `m_y ≈ 0.6–1.0 m`, `I_z ≈ m (0.25·LOA)²`, `J_z ≈ 0.3–0.6 I_z`.
  The large sway added mass is why a boat is slow to start and slow to stop sideways.
- `X, Y, N` = hull + keel + rudder + propeller + prop walk + thrusters + wind + contacts + mooring lines.

### 3.2 Water-relative vs ground velocity
- The current field `c(x, y, t)` is sampled **per hull strip**, not once per boat. That gives current shear across the hull, for example the bow in the stream and the stern in slack water next to a pier.
- All hydrodynamic forces use water-relative velocity (`v_boat − c`). Position integrates ground velocity. This is what makes "ferry gliding" against a river current, and being set onto a pier, come out naturally.

### 3.3 Hull and keel: strip theory with a draft profile
The hull is split into ~20 longitudinal strips from stern to bow. Each strip stores its local draft `d(x)`. The draft is deep at the keel, deep-ish at the rudder skeg, and shallow at the forefoot and bow.

For each strip at longitudinal position `x`:
- Local transverse relative velocity: `v_local = v_r + r·x`, using the local current.
- Cross-flow drag: `dY = −½ ρ C_D,cross d(x) v_local |v_local| dx`, with `C_D,cross ≈ 0.8–1.2`.
- Moment: `dN = x · dY`.

What this produces without extra special cases:
- **Yaw damping**: rotation is resisted by strips at both ends.
- **Bow blowing off**: the bow has little draft, so little lateral grip, while windage is concentrated forward (§3.7). The bow falls off downwind and the stern stays put.
- **Current shear torque.**

On top of the strips, the **keel and rudder are modelled as low-aspect-ratio foils** for lift at small drift angles:
- Lift slope (Helmbold): `C_Lα = 2πA / (2 + √(A² + 4))`. Use the effective aspect ratio, which roughly doubles because of the hull end-plate effect.
- Stall around 15–20°. Above that, blend smoothly into the cross-flow drag regime, so a boat crabbing sideways at low speed behaves like a flat plate, not a wing.
- Induced drag `C_Di = C_L² / (π A e)`.

Surge resistance: `X_hull = −(R_friction + R_residual)(u_r)`. Use an ITTC-57 friction line plus a simple wave-making term that rises steeply above a Froude number of about 0.35. Keep it simple, because mooring happens at 0–4 kn.

### 3.4 Rudder
- **Actuator rate limit**. It is the main thing that makes steering feel real:
  - 32 ft tiller/wheel: ~25 °/s, hard-over ±35°
  - 52 ft wheel/cable: ~10 °/s
  - 80 ft hydraulic: ~4–5 °/s
  The player sets the *wheel* (target) angle. The rudder follows at the limited rate. The HUD shows both.
- **Inflow speed at the rudder**:
  - Ahead, prop wash adds to boat speed. From actuator-disc momentum theory: `V_wash = √(V_a² + 8T / (ρπD²))`, with a mixing fraction for how much of the rudder sits in the slipstream. Hard-over rudder plus a burst ahead **turns the boat almost on the spot** with little headway, even from a standstill.
  - Astern, the prop wash flows forward, *away* from the rudder. The rudder sees only boat speed, and water arrives at its trailing edge. Use a reduced reverse-flow lift slope (~50–60%) and an earlier stall. The result is that **steering in reverse is weak until the boat has sternway**, and the rudder can snap hard over (a "rudder load" warning at speed is a nice touch).
- The force acts at the rudder position `x_R` (aft). It gives side force, yaw moment and a drag component.

### 3.5 Engine, gearbox and propeller
- **Single-lever control**: middle is neutral. Pushing past the detent engages gear, and further travel adds RPM.
- **Gear-shift delay**: 0.5–1.5 s in neutral before engagement (longer on the 80 ft). Shifting at high RPM is penalised or refused, as on real gearboxes.
- **RPM lag**: first-order, `τ ≈ 0.5–1.5 s` depending on engine size.
- **Thrust** from a simple `K_T(J)` curve (advance ratio `J = V_a / (nD)`, wake fraction `w ≈ 0.1–0.2`):
  `T = ρ n² D⁴ K_T(J)`. Reverse efficiency is about 60% of ahead (fixed-pitch prop running backwards).
- **Prop walk**: a lateral force at the prop position:
  `F_walk = k_walk · |T| · f(u_r)`, with `f(u) = 1 / (1 + (u/u₀)²)`, `u₀ ≈ 1–1.5 kn`.
  - Much stronger astern (`k_walk,rev ≈ 3× k_walk,ahead`).
  - Its direction depends on prop handedness, which is set per boat. A right-handed prop kicks the stern **to port** in reverse.
  - It fades as the boat picks up speed, so it matters at low speed, which is exactly the mooring regime.
  - A saildrive (32 ft) has less prop walk than a shaft drive with a shaft angle (52 ft / 80 ft). This is configurable.

### 3.6 Bow thruster (52 ft and 80 ft, optional stern thruster on 80 ft)
- Tunnel thruster at `x_T` near the bow. Rated thrust is ~2.5 kN (52 ft) and ~8–10 kN (80 ft).
- Spool-up of ~0.3 s. Proportional on the 80 ft, on/off on the 52 ft.
- **Speed degradation**: effectiveness falls quickly with forward speed (Coandă and suction effects). Roughly linear to ~0 at 3–4 kn.
- **Duty cycle and overheating**: electric thrusters run only ~2–3 min continuously. A temperature model with cut-out stops the player leaning on it.
- Thrusters also affect the battery state. A battery model is optional and low priority.

### 3.7 Wind
- Ground wind field `w(x, y, t)` = base + **gusts** + **lulls/shifts** + **sheltering**:
  - Gusts: an Ornstein–Uhlenbeck process on speed (~±30%) and direction (~±15°), correlated over a few seconds. Visible gust patches move downwind across the water, so a careful player can read them.
  - Sheltering: buildings, sheds and large moored boats cast reduced-wind wakes downwind (a cheap cone/polygon falloff). This gives realistic "calm under the quay wall, then the gust hits at the end of the pontoon".
- **Apparent wind** = wind − boat ground velocity (including rotation per strip, if cheap).
- **Windage** forces use projected areas: hull side, deckhouse, mast and rigging, furled sails, dodger and bimini. They use angle-dependent coefficients `C_X(γ), C_Y(γ), C_N(γ)` (Blendermann/Isherwood-style tables).
  - The windage centre of effort is forward of the hull's lateral resistance at low speed: high bow freeboard, the mast forward of midships, and roller-furled genoa area. Combined with the shallow bow draft from §3.3, this gives the "bow blows off" behaviour, and a stopped yacht settles roughly beam-to-quarter onto the wind.
  - A beam wind pushes the whole boat sideways. Drift speed is limited by keel cross-flow drag. Rough target: 1–1.5 kn drift for the 32 ft in 20 kn of wind.

### 3.8 Current / stream
Field types are composable per map:
- **Uniform**, with an optional tidal sinusoid in speed and direction.
- **River profile**: speed peaks mid-channel and falls toward the banks (a power-law/parabolic profile), following a channel centreline spline.
- **Obstruction effects**: slack water and eddies just downstream of piers and pontoon heads. Each obstruction gets a cheap analytic wake and eddy patch, so an exact flow solver is not needed.
- **Grid field** (optional): a precomputed vector grid per handmade map, bilinear interpolation.
- Visualised with advected particles, plus optional arrows.

### 3.9 Shallow water (stretch)
- Depth grid: grounding when keel draft exceeds depth, plus increased resistance and sluggish turning at small under-keel clearance. Useful for tidal marinas.

### 3.10 Contacts, fenders and damage
- Collision geometry: the boat hull outline polygon against static polygons (quays, pontoons, piles) and moored-boat polygons.
- **Fenders** are compliant spring-dampers at fixed hull positions, adjustable before the start. The hull itself is a stiff contact with friction.
- Impact energy and speed are logged. Above thresholds there is a scrape (scoring penalty), then damage, then "holed". Contacts with other boats are penalised more than fendered pier contact.

### 3.11 Mooring lines
- Lines are **tension-only elastic springs** with damping (nylon ~15–25% stretch at working load) between a boat cleat (bow, midship, stern, port/starboard) and a shore bollard or cleat.
- Crew actions (hotkeys or radial menu): "step off with midship line" (only when within ~0.6 m of the pontoon and below ~0.5 kn), "lasso bollard" (range ~3 m), "make fast", "ease", "take in slack", "slip".
- This enables real techniques: **motoring against a midship or aft spring with the rudder turned away** to pull the boat alongside, springing off the bow or stern, and lines holding the boat against wind and current.
- Lines produce forces in the physics, so a badly secured boat drifts off.

---

## 4. Boat definitions (data-driven JSON)

Approximate starting values, to be tuned against the validation targets in §8:

| | 32 ft | 52 ft | 80 ft |
|---|---|---|---|
| LOA / LWL | 9.8 m / 8.5 m | 15.8 m / 14 m | 24.4 m / 21.5 m |
| Beam | 3.3 m | 4.7 m | 6.0 m |
| Displacement | 4,500 kg | 18,000 kg | 50,000 kg |
| Draft | 1.8 m fin | 2.4 m | 3.5 m (lifting option) |
| Engine | 20 hp saildrive | 110 hp shaft | 250 hp shaft |
| Prop | 2-blade 0.38 m | 3-blade 0.55 m | 4-blade 0.80 m |
| Prop walk | low | medium | medium-high |
| Rudder rate | ~25 °/s | ~10 °/s | ~4–5 °/s |
| Gear delay | 0.5 s | 0.8 s | 1.5 s |
| Bow thruster | none | ~2.5 kN on/off | ~9 kN proportional |
| Stern thruster | none | none | optional |
| Windage (side) | ~12 m² | ~28 m² | ~55 m² |

Each boat JSON has: hull outline polygon, strip draft profile, keel/rudder foil geometry and positions, prop position/diameter/handedness/K_T table, windage areas and CE position, cleat and fender positions, actuator rates, and thruster specs. A **live tuning panel** (dev mode) edits these at runtime.

---

## 5. Maps and scenarios

### 5.1 Map schema (JSON)
- `land` / `quay` / `pontoon` / `pile` polygons (static colliders), with render style.
- `bollards`, `cleats`: points where lines can attach.
- `berths`: target zones (polygon + heading + side), with occupancy.
- `mooredBoats`: hull type, scale, pose, fenders out.
- `current`: a composition of field primitives (§3.8).
- `wind`: base direction/speed, gust profile, shelter casters.
- `depth` (optional), `start`: pose and speed, `objective`, `timeLimit`.

### 5.2 Handmade scenario set (v1)
1. **Open-water drills**: stopping distance, turning circles, prop walk demo, back-and-fill turn in a box.
2. **River pier, alongside**: quay parallel to a 1.5–2.5 kn stream. Come in upstream, ferry-glide, and fit into a gap between two moored boats (gap = LOA + 30–50%).
3. **River pier, downstream approach**: wind against current, and turning in the stream first.
4. **Marina, finger berth**: bows-in, then stern-in (reversing with prop walk) in a fairway of about 1.5×LOA. Crosswind from the beam.
5. **Marina, box berth between piles**: lasso the windward pile.
6. **Fuel dock**: tight T-head with a gusty offshore breeze.
7. **Mooring buoy pickup** in wind against tide.
8. Stretch: **Med-mooring** stern-to with lazy lines or anchor, a **lock chamber** with turbulence, a **tidal harbour** with a depth grid.

### 5.3 Procedural generator (seeded)
- Inputs: seed, map type (`riverPier | marina | harbourWall | fuelDock | buoyField`), boat class, difficulty.
- Pipeline:
  1. **Layout grammar per type**:
     - Marina: main pontoon spine, then fingers at spacing from a berth-width table, fairway width ≥ k·LOA (k depends on difficulty), breakwater, entrance.
     - River: centreline spline, banks, quay segments, piers, mooring piles.
  2. **Occupancy**: fill berths with moored boats sampled from a size distribution (various hull outlines, colours, some with bowsprits or davits that stick out). Leave free the target berth plus a few decoys.
  3. **Target selection**: a berth that fits the player boat with a margin based on difficulty.
  4. **Environment**: wind and current sampled within difficulty bands, kept consistent with geography (river current along the channel, shelter from buildings).
  5. **Feasibility check**: an A* clearance search with a disk of radius ≈ 0.6·LOA from start to berth, and a fairway width check. Reject and resample if it fails.
- Output is the same JSON schema as handmade maps, so the two can be mixed. Seed sharing reproduces a map exactly.

### 5.4 Objectives and scoring
- **Moored** = inside the target berth polygon, heading within tolerance, speed below 0.1 kn, and the required lines made fast (for example bow + stern + one spring) with the boat held steady for 10 s.
- Score from: time, contacts (count, max impact energy), damage, thruster seconds, gear shifts, and distance travelled (efficiency). Medals per scenario.
- **Replay**: the input log plus seed reproduces the run deterministically. Scrubbable, with an optional force-vector overlay.

---

## 6. Rendering, HUD and controls

**Rendering (Canvas 2D)**
- Camera: follow-boat (heading-up or north-up), free pan/zoom, auto-zoom near the berth.
- Layers: water (subtle tint by depth), current particles, wind ripple streaks and gust patches, land/quays/pontoons, moored boats, player boat with fenders, lines (sag drawn when slack, straight and coloured when taut), wake trail.
- Debug overlay: force vectors (hull, keel, rudder, prop, walk, thruster, wind, lines), CLR and windage CE markers, velocity vectors (ground vs water).

**HUD**
- SOG and STW, heading, apparent wind dial, current arrow at the boat.
- Wheel vs actual rudder angle, throttle lever with gear state and RPM, thruster heat bar.
- Distance-to-berth hints (optional, by difficulty), contact warnings.

**Controls**
- Keyboard:
  - `A/D` wheel. Hold to turn, with an optional auto-centre toggle.
  - `W/S` throttle lever, with a detent through neutral.
  - `Space` neutral.
  - `Q/E` bow thruster, `Z/C` stern thruster.
  - `1–6` line actions.
  - `F` fenders, `V` camera, `Tab` overlay.
- Gamepad: sticks for wheel and throttle, shoulder buttons for thruster.
- Touch: on-screen wheel and lever.
- **Sound** (polish phase): engine RPM loop with gear clunk, thruster whine, fender squeak and rope creak, contact thud. Web Audio API.

---

## 7. Project structure

```
src/
  physics/
    math.ts            vec2, rotation, interpolation
    rng.ts             seeded PRNG
    boat.ts            state, EOM, integration step
    hull.ts            strip theory, surge resistance
    foil.ts            lift/drag/stall model (keel, rudder)
    propulsion.ts      engine, gearbox, propeller, prop walk, prop wash
    thruster.ts
    wind.ts            field, gusts, shelter, windage coeffs
    current.ts         field primitives + composition
    contact.ts         polygon collision, fenders, damage
    lines.ts           mooring line springs + crew actions
    world.ts           steps everything at a fixed dt
  boats/               32ft.json, 52ft.json, 80ft.json
  maps/
    schema.ts
    handmade/*.json
    generator/         marina.ts, river.ts, harbour.ts, feasibility.ts
  render/              renderer, camera, particles, hud, debugOverlay
  input/               keyboard, gamepad, touch, command mapping
  game/                scenario runner, objectives, scoring, replay
  ui/                  menus, boat/map select, tuning panel
tests/
  physics/*.test.ts    validation scenarios (see §8)
```

---

## 8. Validation (headless tests that keep the physics honest)

Each test spawns a boat in a test world, applies a scripted input and asserts a behaviour band:

| Behaviour | Expected (approx.) |
|---|---|
| Max speed under power | 32 ft ~6.5 kn, 52 ft ~8.5 kn, 80 ft ~10 kn |
| Stopping distance from cruise, full astern | ~1–2 LOA for 32 ft, more for 80 ft |
| Turning circle at 4 kn, hard over | ~2.5–3.5 LOA |
| **Prop-wash kick**: hard over + 2 s burst ahead from rest | yaw ≥ 20°, forward travel < 0.5 LOA |
| **Prop walk**: from rest, astern, rudder centred, RH prop | stern swings to port. Effect fades above ~2 kn sternway. |
| **Reverse steering**: rudder over at 0.5 kn astern | turns much more slowly than the same rudder ahead at 0.5 kn |
| **Rudder rate**: hard-over to hard-over | matches the configured time |
| **Beam wind drift**: 20 kn, stopped | lateral drift 1–1.5 kn (32 ft). The bow falls off. Settles beam-to-quarter onto the wind. |
| **Current**: 2 kn uniform, engine off | the boat drifts with the current exactly (no hydrodynamic force at zero relative velocity) |
| **Thruster vs speed** | yaw rate from thruster at 4 kn < 20% of that at rest |
| **Determinism** | same seed + input log gives an identical end state |

---

## 9. Milestones

| # | Milestone | Deliverable |
|---|---|---|
| M0 | Scaffold | Vite + TS + Vitest, fixed-step loop, canvas, camera, keyboard input |
| M1 | Core hull physics | 3-DOF EOM, added mass, strip-theory hull, keel foil, rudder with rate limit, a simple thrust input. Debug overlay plus live tuning panel. First validation tests. |
| M2 | Propulsion | Engine/gear/lever, K_T prop, prop wash over the rudder, reverse-flow rudder, prop walk, bow (and stern) thrusters with heat. All 3 boat JSONs tuned against §8. |
| M3 | Environment | Wind (gusts, shelter, windage with CE), current fields (uniform, river, eddies), per-strip sampling, particle visualisation |
| M4 | World and contacts | Map schema, static colliders, moored boats, fenders, damage. Handmade scenarios 1–4. |
| M5 | Lines and objectives | Mooring lines and crew actions, moored detection, scoring, results screen, replay |
| M6 | Procedural maps | Marina, river and harbour generators, feasibility check, seed sharing, difficulty bands |
| M7 | Polish | HUD art, sound, gamepad/touch, menus, tutorial drills, remaining handmade scenarios |
| Stretch | — | 3D view (three.js), Med-mooring with anchor, locks, tide + depth grid, AI traffic, wave chop |

The first playable target is end of M2, on open water. The first "real" mooring game is M4–M5.

---

## 10. Risks and open questions

- **Tuning realism**: the coefficients are approximate. Mitigate with the validation table, the live tuning panel, and ideally feedback from experienced skippers on "feel". Keep all coefficients in data files, not in code.
- **Stiff contacts and lines** can blow up the integrator. Mitigate with sub-stepping, damping, and clamped spring forces.
- **Line-handling UX** is the hardest UI problem. Prototype it early (end of M4) with simple hotkeys before building a radial menu.
- **Questions for you:**
  1. Is a top-down 2D view acceptable for v1, or is a 3D/over-the-shoulder view important from the start?
  2. Default prop handedness and drive type per boat (saildrive vs shaft)? Should these be user-selectable?
  3. Is the audience training-oriented (realism first, metrics) or casual (more forgiving, medals)? Both are possible via difficulty, but it affects defaults.
  4. Should line handling be in v1, or is "stopped in the berth zone" enough at first?
  5. Is there a specific real harbour or river you'd like as a handmade map?
