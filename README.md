# MooringSim

A browser simulator for close-quarters boat handling: bring a 32, 52 or 80 ft yacht alongside a river quay, into a marina box or onto a mooring buoy, in wind and current, and get the lines ashore.

**Play it: https://j-hudecek.github.io/MooringSim/**

![MooringSim demo: wind, bow thruster, transit mark, prop walk, lines and crew, scoring, collisions](docs/mooringsim-demo.gif)

Full-quality version: [docs/mooringsim-demo.mp4](docs/mooringsim-demo.mp4) (1280×720, 2.4 MB)

## What's in it

- **Realistic handling**: a 3-DOF manoeuvring model with added mass, keel and rudder lift, and a rudder that takes time to turn. The rudder bites less going astern, prop wash over the rudder turns her even from a standstill, and prop walk matters at low speed. The prop's handedness is random each run and you have to find out which way it kicks.
- **Engine and thrusters**: a single-lever throttle with a gear delay, and bow (and stern) thrusters on the bigger boats with spool-up, heat cut-out and visible wash.
- **Wind and current**: direction-stable wind with travelling gusts. Ripples and whitecaps get stronger with the wind, from Beaufort 4 up. A side wind pushes the boat and turns her, because the bow sits shallower in the water than the stern. River current runs faster mid-stream, and there's tidal stream in the harbour.
- **Maps**: handmade scenarios (river pier, marina finger and box berths, fuel dock, buoy field) plus a seeded generator. The map is fitted to the boat you pick.
- **Two modes**:
  - *Precision berthing*: stop inside the berth box, lying straight, for 5 s.
  - *Lines and crew*: send crew to the bow, midships or stern, step ashore when the gap is small and the boat slow, throw lines to crew already ashore, hook a buoy, and haul or ease the lines. The lines are elastic: they show their load and can part. Secured means a working forward line and aft line, with the boat neat in the berth.
- **Collisions**: hit a pier or another boat gently and it's a touch or a bump; too hard and the run is over. Fenders help.
- **Score out of 1000**: time against a par based on driving straight in at hull speed, touches and bumps, and how many commands you gave the crew. Your best is kept per map, boat and mode.
- **Seeing your motion**: right-click a fixed object to keep a transit, a bearing line from the bow plus a ghost of where it ran 4 s ago. There's a head-up camera by default.

Press **H** in the game for every key. The basics:

| Key | Action |
| --- | --- |
| W / S | lever ahead / astern (stops at neutral) |
| Space | neutral |
| T | auto-neutral: the lever springs back, for gentle kicks |
| A / D | wheel (R: auto-centre) |
| Q / E, Z / C | bow / stern thruster |
| 1–4, click | select crew; click deck cleats, shore cleats, buoys |
| [ / ] / Del | haul / ease / let go the selected line |
| F, V, P, Esc | fenders, camera mode, pause, menu |

## Running it

```sh
npm install
npm run dev        # Vite dev server on http://localhost:5173
npm test           # headless physics and game tests (Vitest)
npm run build      # typecheck + production build
```

Every push to `main` is tested, built and published to GitHub Pages by [.github/workflows/pages.yml](.github/workflows/pages.yml).

Add `?dev` to the URL for the force overlay with the prop handedness revealed (Tab) and a console hook.

## Docs

- [PLAN.md](PLAN.md): the design, including the physics model, maps, scoring and validation targets.
- [CLAUDE.md](CLAUDE.md): architecture rules and the parallel work streams.
- [scripts/record-demo.mjs](scripts/record-demo.mjs): re-records the demo video.
