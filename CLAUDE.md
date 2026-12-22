# MooringSim — agent guide

Browser ship-mooring simulator. The full design is in [PLAN.md](PLAN.md); read the section for your stream before starting.

## Commands
- `npm run dev`: Vite dev server
- `npm test`: Vitest (headless physics tests in `tests/`)
- `npm run typecheck`: `tsc --noEmit`
- `npm run build`: typecheck + production build

Run `npm run typecheck && npm test` before every commit.

## Product decisions (see PLAN.md §0)
2D top-down. Realism first. Prop handedness is random per run and hidden from the player. Lines come later. Wind is stable in direction (gusts, ≤ ~±15° shifts, no reversals).

## Architecture rules
- **SI units** internally (m, kg, s, N, rad). Convert to knots/feet/degrees only in UI.
- **Frames:** world x east, y north, heading CCW from +x. Body +x is the bow, +y is port.
- **The physics is pure:** no DOM in `src/core`, `src/physics`, `src/environment`, `src/boats` or `src/maps`. All randomness comes from `src/core/rng.ts` (seeded), so runs are deterministic.
- **Physics plug-ins:** every force or actuator is a `PhysicsModel` (`src/core/types.ts`). `src/physics/world.ts` calls `update()` on every model, then sums `forces()`, then integrates.
- **Cross-module data** goes through `BoatState.act`. For example, propulsion writes `propWashSpeed` and the rudder reads it. Don't import another stream's module just to share values.
- **Tunable numbers** go in boat/map data, not hard-coded in models.

## Parallel work: streams and worktrees
Each stream works in its own git worktree under `../sailsim-wt/<stream>` on branch `feat/<stream>`. A stream edits **only the files it owns**.

| Stream | Branch | Owns | PLAN.md |
|---|---|---|---|
| physics-core | `feat/physics-core` | `src/physics/{world,hull,keel,rudder,foil}.ts`, `src/boats/**` (except propulsion/thruster sub-objects), `tests/physics/**` (except files below) | §3.1–3.4, §8 |
| propulsion | `feat/propulsion` | `src/physics/{propulsion,thrusters}.ts`, `propeller`/`engine`/`*Thruster` blocks in boat configs, `tests/physics/propulsion*.test.ts` | §3.5–3.6 |
| environment | `feat/environment` | `src/environment/**`, `src/physics/windage.ts`, `windage` blocks in boat configs, `tests/environment/**` | §3.7–3.9 |
| maps | `feat/maps` | `src/maps/**`, `tests/maps/**` | §5 |
| render-ui | `feat/render-ui` | `src/render/**`, `src/input/**`, `src/ui/**`, `src/main.ts`, `index.html` | §6 |

Later streams, once the ones above have landed: **contacts-lines** (`src/physics/{contact,lines}.ts`, §3.10–3.11) and **game** (`src/game/**`, §5.4).

### Shared files (coordinate before touching)
- `src/core/types.ts`: the contracts. Changes must be **additive**: add new optional fields and never rename or remove existing ones. Make the change as its own small commit, merge it to `main` first, then rebase the other streams onto it.
- `src/physics/models.ts`, `src/core/math.ts`, `src/core/rng.ts`, `package.json`: same rule. New dependencies need a reason in the commit message.

### Workflow
1. Before starting: `git fetch` (if a remote exists), then `git rebase main`.
2. Keep commits small. Replace the `PLACEHOLDER` code in your files. `TODO(<stream>)` comments mark your scope.
3. Add validation tests from PLAN.md §8 for the behaviour you implement.
4. Merge to `main` when the stream (or a coherent slice of it) is green. Other streams then rebase.
5. New worktree: `powershell -File scripts/new-worktree.ps1 <stream>`.
