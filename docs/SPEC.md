# Specification

Needed for stages 0 to 2; also defines the shared interfaces. Tags next to numbers:

- **[physics]** a formula or constant from the literature;
- **[reference]** verified by the script `reference/met_reference.py`;
- **[TUNE]** an initial game value. Tuned, not measured; may be changed.

## 1. Versions

Checked on 2026-12-24: they install together, and `tsc`, `vite build`, and `vitest` pass on an empty project. Rendering with these versions has not been tested.

| Package | Version |
| --- | --- |
| three, @types/three | 0.188.0 |
| @dimforge/rapier3d | 0.21.0 |
| typescript | 7.1.2 |
| vite | 8.4.6 |
| @playwright/test | 1.66.1 |
| oxlint | 1.99.0 |

For the Python reference: numpy, matplotlib, metpy 1.7.1.

Decided by the author on 2026-12-24: Bun is the package manager and script runner (`bun.lock`, no npm lockfile), oxlint is the linter, GitHub Pages hosts the scene. `typescript-eslint` was ruled out: 8.77.0 requires TypeScript below 6.1.

Decided by the author on 2026-12-26: the build and all tests run on Bun, and Vitest is removed.

- The unit tests run with `bun test`. Its settings are in `bunfig.toml`, the time limit of a test and the slow files that `critical` leaves out are in `package.json`. `--parallel` gives every file a fresh global object, spread over several processes. `tests/bun-test.d.ts` declares the types of the part of `bun:test` that the tests use, so no package is needed for them.
- Vite stays and runs on Bun. Bun's own bundler leaves the worker of the storm out: `bun build ./index.html` (Bun 1.5.0, tried on 2026-12-26) keeps the address `./storm-worker.ts` in the script as it is and makes no file for it. The build has the same files, byte for byte, on Bun and on Node.
- The runner of the browser tests, Playwright, also runs on Bun. `vite` and `playwright` ask for Node in their first line, so the scripts in `package.json` start them with `bun --bun`. Without it, as in a plain `bunx playwright`, they run on Node wherever it is installed.

Measured on 2026-12-26 on the M4 Max with 4 processes, other work running; the 1325 unit tests pass in all three:

| | All unit tests | Without the slow files |
| --- | --- | --- |
| Vitest on Node 24 | 82 s | 9 to 13 s |
| Vitest on Bun | 40 to 42 s | 3 to 5 s |
| `bun test` | 30 s | 3 s |

What this changes for the tests: Bun has the engine of Safari, JavaScriptCore, and Node has V8, the engine of Chrome. The tolerances are the same as before. From now on V8 runs only what the browser tests run in Chromium:

- covered: the storm on the page. Its worker gives exactly the values of `createStorm`, both in V8; wind, pressure, precipitation, cloud and funnel agree with the GPU within the tolerances; the random numbers are the expected ones; the pages and the pictures work;
- not covered: `golden.json` (parcel, indices, vortex), the statistics over many storms, and every other unit test. No test compares the numbers of the storm in V8 with fixed ones or with those of JavaScriptCore. Only a large difference would show, in the pictures or in which seeds have a tornado (`viewer`). `sky` and `grass` compute the values that they expect of the GPU in the runner, so now in JavaScriptCore.

## 2. Structure

```text
src/
  atmosphere/   profile, parcel ascent, hodograph, indices
  storm/        phases, wind, precipitation, vortex
  world/        tiles, roads, surface
  vehicle/      vehicle
  radar/        delayed volume scan
  render/       three.js and TSL
  audio/
  game/         forecast, scoring, progress, the storm's thread and its client, the player at the bottom of the page
  config/       all values tagged TUNE
  debug/        settings and times for the player, benchmark and 2D viewer
tests/
  soundings/    real soundings for the tests, see ATTRIBUTION.md
tools/map/      map building (Python, GDAL)
tools/soundings/  download of the real soundings, with checksums
tools/moments/  the small pictures of the cards of the player, see 2.42
tools/look/     pictures, sheets, trembling, shader memory and frame time of builds, see 2.37
tools/assets/   model download and preparation, see ASSETS.md
assets/         manifest.json: source, author, license of each model
assets-src/     model source files, not in regular git
public/models/  finished .glb files
reference/      reference, do not edit by hand
docs/
```

Dependencies go one way: `atmosphere` → `storm` → `vehicle`, `radar`, `render`, `audio` → `game`. The `world` module does not depend on the weather. A linter rule catches violations.

The exact rules are in `.oxlintrc.json`, and `tests/dependency-direction.test.ts` checks them. `config` imports nothing and is open to every module; `debug` may import everything, and no module imports it. Only `vehicle` imports Rapier; only `render` and `debug` import three. The entry point `src/main.ts` is not restricted. In `config`, `atmosphere`, `storm`, `world`, `vehicle`, and `radar`, the system clock and `Math.random` are forbidden.

## 3. Interfaces

```ts
type Vec2 = readonly [east: number, north: number];
type Vec3 = readonly [east: number, north: number, up: number];

interface Sounding {            // arrays of equal length, height increases
  z: Float64Array;              // m above ground
  p: Float64Array;              // Pa
  t: Float64Array;              // K
  qv: Float64Array;             // kg/kg
  u: Float64Array;              // m/s
  v: Float64Array;              // m/s
}

interface DayIndices {
  cape: number; cin: number;    // J/kg, cin is negative
  lcl: number; lfc: number | null; el: number | null;   // m
  shear6: number;               // m/s
  srh1: number; srh3: number;   // m²/s²
  motion: Vec2;                 // m/s
  stp: number;
}

type Phase = 'tower' | 'organizing' | 'rfd' | 'tornado' | 'rope' | 'decay';

interface TornadoState {
  pos: Vec2;                    // point at the ground
  topOffset: Vec2;              // offset of the top relative to the bottom
  vm: number;                   // max tangential speed, m/s
  rm: number;                   // its radius, m
  base: number;                 // base height under the mesocyclone, m
}

interface StormState {
  time: number;                 // s from scenario start
  phase: Phase;
  phaseProgress: number;        // 0..1
  cycle: number;                // 0 for the first mesocyclone, 1 for the next one
  pos: Vec2;                    // mesocyclone center
  motion: Vec2;                 // velocity of pos and of the tornado, m/s
  mesoV: number; mesoR: number; // max tangential speed, m/s; its radius, m
  rfd: number;                  // 0..1
  tornado: TornadoState | null;
}

interface StormSim {
  readonly indices: DayIndices;
  step(dt: number): void;       // dt is always 0.1 s
  state(): StormState;
  windAt(p: Vec3, out: Float64Array): void;   // wind relative to the ground
  pressureDeficitAt(p: Vec3): number;         // Pa
  precipAt(p: Vec3): { rain: number; hail: number };   // mm/h; diameter, mm
  precipitation(): Precipitation;             // the two maps that precipAt blends, for the GPU
}

declare function createStorm(sounding: Sounding, seed: number): StormSim;
```

The randomness of the storm comes only from `src/storm/random.ts`, the Threefry-4x32-20 generator of [Salmon et al. (2011)](https://doi.org/10.1145/2063384.2063405). The same seed and stream always give the same numbers, all in [0, 1):

```ts
const streams = { phases: 0, tornado: 1, precipitation: 2, gusts: 3, wind: 4, land: 5, cloud: 6, lightning: 7, birth: 8, cumulus: 9, cirrus: 10, width: 11, subvortices: 12 };   // append only, never renumber
declare function createRandom(seed: number, stream: Stream): () => number;   // a sequence
declare function randomAt(seed: number, stream: Stream, x: number, y: number, z: number, t: number): number;   // integer coordinates
```

Drawing more numbers from one stream does not change the others. `randomAt` has no state; it is meant for noise that depends on position and time.

## 4. Atmosphere

### Constants [reference]

`g = 9.81`, `Rd = 287.04`, `Rv = 461.5`, `cp = 1005`, `Lv = 2.5e6`, `eps = Rd / Rv`, `p0 = 1e5`.

### Moisture [physics]

```text
es(T)  = 611.2 * exp(17.67 * (T - 273.15) / (T - 29.65))     Bolton (1980)
qs(T,p)= eps * es / (p - es)
Tv     = T * (1 + q/eps) / (1 + q)
```

### Generated Weisman and Klemp profile [physics]

```text
s      = min(z / 12000, 1) ^ 1.25
theta  = 300 + 43 * s                                  z <= 12000
theta  = 343 * exp(g * (z - 12000) / (cp * 213))       z >  12000
RH     = 1 - 0.75 * s, above 12000: 0.25
qv     = min(qv0, RH * qs)
```

Pressure: hydrostatics via the Exner function, `d(pi)/dz = -g / (cp * theta_v)`. Step 50 m up to 15 km. The moisture exponent is 5/4 and 3/4 is only the factor in front, as in [CM1](https://github.com/NCAR/CM1/blob/main/src/base.F) (`isnd = 5`), [ARPS](https://arps.caps.ou.edu/arpsbrowser/arps5.2.8browser/html_code/arps/inibase3d.f90.html), and [Chavas and Dawson (2020)](https://arxiv.org/abs/2004.11636), which all cite Weisman and Klemp (1982). The 1982 paper itself was not available to read.

### Parcel ascent [reference]

1. The parcel is taken at the ground. The LCL is found exactly, by bisection on pressure.
2. Dry ascent up to the LCL, pseudoadiabat above it, RK4 with a step of no more than 200 Pa.
3. Buoyancy `B = g * (Tv_parcel / Tv_env - 1)`.
4. LFC: the first height not below the LCL where `B > 0`. EL: the last such height.
5. CAPE: the sum of positive `B` from LFC to EL. CIN: the sum of negative `B` below the LFC. Before summing, `B` is interpolated to a 5 m step.

Do not round the LCL to a grid node. With a 50 m step this overestimated CAPE by 6–17%.

### Hodograph for generated days

```text
a = clamp(z/2000, 0, 1) * PI/2;   k = clamp((z-2000)/4000, 0, 1.5)
u = u0 + L * (1 - cos a) + S * k
v = v0 + L * sin a
```

| Name | u0, v0 | L | S |
| --- | --- | --- | --- |
| weak | -1, 4 | 4 | 8 |
| moderate | -2, 6 | 8 | 14 |
| strong | -3, 8 | 12 | 18 |
| extreme | -4, 8 | 15 | 17 |

### Real soundings

`parseSounding` in `src/atmosphere/raob.ts` turns the text of one CSV file from the [Iowa State archive](https://mesonet.agron.iastate.edu/archive/raob) into a `Sounding`. It does not read files or the network.

- **Heights** are counted from the surface row (`levelcode` 9). Rows at or below the ground are dropped, among them the mandatory pressures with a height computed for below the ground.
- **Levels:** many rows have only a temperature or only a wind. Each becomes a level, and the missing values are interpolated linearly with height: temperature, dew point, and the two components of the wind. A temperature without a dew point is not used. The sounding ends where the temperature or the wind ends.
- **Equal levels:** heights are rounded to 1 m and pressures to 0.1 hPa. If two rows have the same height or the same pressure, one of them becomes the level.

An `IncompleteSounding` with a message is thrown when

- there is not exactly one surface row, or it lacks a value;
- the pressure rises with height;
- temperature or wind ends below 6 km, which the indices need;
- the parcel still rises where the sounding ends, because CAPE would be cut off without a sign;
- a gap that starts below 16 km is wider than 3 km. The mandatory levels up to 100 hPa are at most about 2.7 km apart, so one is missing. For the wind below 3 km the limit is 1 km, because of SRH.

### Motion and indices [physics]

- **Bunkers, right-moving storm:** the 0–6 km mean wind plus 7.5 m/s to the right of the shear. Shear: the 5.5–6 km mean wind minus the 0–0.5 km mean. All means are pressure-weighted, [as at SPC](https://spc.noaa.gov/exper/soundings/help/vectors.html). MetPy weights slightly differently, with a difference of up to 0.5 m/s.
- **SRH:** `sum(ur[i+1]*vr[i] - ur[i]*vr[i+1])`, where `ur, vr` is the storm-relative wind.
- **STP, fixed layer variant,** [SPC](https://spc.noaa.gov/exper/mesoanalysis/help/help_stor.html):

```text
STP = CAPE/1500 * clamp((2000-LCL)/1000, 0, 1) * SRH1/150
      * shearTerm * clamp((200+CIN)/150, 0, 1)
shearTerm = 0 when shear6 < 12.5, otherwise min(shear6, 30)/20
```

### Reference values [reference]

| qv0, g/kg | CAPE | CIN | LCL, m | LFC, m | EL, m |
| --- | --- | --- | --- | --- | --- |
| 12 | 920 | -93 | 1299 | 2265 | 9855 |
| 14 | 1894 | -47 | 997 | 1595 | 11390 |
| 16 | 3067 | -22 | 731 | 1090 | 12215 |

| Hodograph, qv0 = 14 | shear6 | SRH1 | SRH3 | motion | STP |
| --- | --- | --- | --- | --- | --- |
| weak | 12.6 | 26 | 69 | 6.09, 0.15 | 0.14 |
| moderate | 23.4 | 73 | 164 | 9.77, 5.56 | 0.72 |
| strong | 32.3 | 136 | 278 | 12.94, 10.98 | 1.72 |
| extreme | 35.3 | 186 | 357 | 14.21, 13.63 | 2.35 |

The full numbers are in `reference/golden.json`. Tolerance for the `ours` fields: 0.5% or 5 m. For the `metpy` fields: 2.5% for CAPE and SRH, 10 m for LCL, 0.6 m/s for motion.

The reference for the real soundings is `reference/soundings.json`, made by `reference/sounding_reference.py` from the same files. The days and tolerances are in section 9.

## 5. Storm

### Phases [TUNE]

| Phase | Duration, min | What changes |
| --- | --- | --- |
| tower | 5–10 | Cloud and precipitation grow |
| organizing | 5–10 | mesoV from 10 to 20–30 m/s, the wall cloud lowers |
| rfd | 3–6 | rfd from 0 to 1, the outcome is decided |
| tornado | 3–20, with a weak stage up to 5 more | vm and rm change smoothly |
| rope | 1–4 | First rm and vm fall to those of a thin rope while the tilt increases, then vm falls to 0 |
| decay | 5–10 | Either the end or a new organizing phase farther east |

Tornado probability at the end of `rfd` [TUNE]: `min(0.8, 0.08 + 0.22 * STP)`. When `mesoV < 15` the probability is zero. This is a game formula: STP was not designed as a probability. Benchmark: [at least 75% of supercells](https://repository.library.noaa.gov/view/noaa/48433/noaa_48433_DS1.pdf) do not produce a tornado.

Tornado strength [TUNE]: `vm` from 30 to 100 m/s, lognormal, median `35 + 12 * STP`. `rm` from 30 to 500 m, in 15% of the tornadoes from 500 to 750 m, independent of `vm`. Base under the mesocyclone: `0.55 * LCL`, because the inflow is rain-cooled.

The code is in `src/storm/phases.ts`, the values in `src/config/storm.ts`. What the table leaves open [TUNE]:

- **Changes** follow `x² (3 - 2x)` within a phase, so nothing jumps between phases. `mesoV` goes from 0 to 10 m/s in `tower` and keeps its highest value from `rfd` to `rope`. In `decay` it falls to 0, or to 10 m/s if a new cycle follows, and `rfd` falls to 0. `mesoR` is the same for the whole storm.
- **Without a tornado** `rfd` is followed by `decay`.
- **New cycle:** after every `decay` with a chance of 0.5, without a limit on their number. During that `decay` the mesocyclone moves 3–5 km farther east in addition to its usual motion, and `motion` contains this. After the last `decay` the phase stays `decay` with the progress 1, without a mesocyclone, and `pos` moves on.
- **Without an LFC** `tower` is followed by `decay`, and `mesoV` stays 0. Otherwise `mesoV` does not depend on the day and is at least 20 m/s, so the rule for `mesoV < 15` has no effect with the present values.
- **Strength:** the limits and the median are those of the highest value during the life of the tornado. Values outside the limits are set to the limit, which leaves the median unchanged. The standard deviation of `ln vm` is 0.25. `rm` is lognormal with the median 120 m, a standard deviation of `ln rm` of 0.6, and no correlation with `vm`. A wide tornado, 15% of them, has an even value from 500 to 750 m instead, see task 2.11.
- **Life of a tornado:** `vm` begins at 0, is highest after 30–70% of the phase `tornado`, and falls to 90% by its end. `rm` goes from 40% to 100% and 70% in the same way, with its own time of the highest value.
- **Weak stage:** 40% of the tornadoes begin with one of 2 to 5 min, which comes on top of the phase `tornado`. `vm` rises to 29–33 m/s and falls to 21–24 m/s about once a minute, at most 0.8 of the highest `vm` of this tornado. So dust already turns at the ground, while the funnel comes down about a third of the way and goes back up. Then the tornado grows as above. `rm` stays at 40%.
- **Rope:** in the first half of `rope`, `rm` falls to `15 m * sqrt(highest rm / 120 m)`, 7.5 to 31 m. A tornado wider than 500 m counts here as one of 500 m and shrinks to 350 m before the rope, so it does not get thin faster than others. In the same time `vm` falls from its 90% to `32 m/s * sqrt(highest vm / 60 m/s)`, 23 to 41 m/s, stays there until 70% of the phase and then falls to 0. In the picture the funnel hangs down nearly as far as before while it gets thin, and then dissolves from the ground up.
- **Position:** the tornado stands under the center of the mesocyclone and moves with it. The top is ahead of the bottom, within 40° of the direction of the storm, by 0.15 of the base height. In the first 80% of `rope` this grows to 1.2 base heights, but at most to 0.75 of the radius of the wall cloud (`0.45 * mesoR`), so that the cloud still carries the rope.
- **Randomness:** the stream `phases` decides the course of events, `tornado` the strength and the tilt, `birth` the weak stage. Every cycle draws the same number of values.

**Changed after the tornado research.** The author agreed to these on 2026-12-25, after a draft beside photos. The values above are the new ones.

| | Before | Now | Measured |
| --- | --- | --- | --- |
| Wind of a thin rope | `vm` kept its 90% | `32 * sqrt(highest vm / 60)`. The strongest wind at 10 m with gusts at 65% of `rope`, median of 60 seeds: 38 m/s on the moderate, 53 on the strong, 59 on the extreme day. On the weak day 32, from only 6 tornadoes | Debris at 40 to 60 m/s, 25 to 50 m from the axis: [Union City, 1973](https://repository.library.noaa.gov/view/noaa/17631/noaa_17631_DS1.pdf) |
| Weak stage | None | 40% of the tornadoes, 2 to 5 min | 10 and 14 min in two well-timed cases; shorter here for the game |
| `vm` and `rm` | Correlation 0.3 | None | Radars found almost none |
| Width | `2 rm` at most 1000 m | 15% have a highest `2 rm` of 1000 to 1500 m, see task 2.11 | 10 to 15% are wider than 1 km when their wind is strongest: [Wurman et al. (2021)](https://doi.org/10.1073/pnas.2021535118) |
| Base under the mesocyclone | 0.7 LCL | 0.55 LCL | 0.40 to 0.51 of the main base in [two storms](https://studio.m-anage.com/ams/36Radar/webprogram/Manuscript/Paper228339/36th-radar-conf-ext-abs-4ap2-atkins.pdf) |

A lower base lets a funnel reach the ground at a lower `vm`. The tables below for task 1.4a were made before these changes: the wind of the rope in them is too strong now.

**Changed after stage 1 was accepted (task 1.4a).** The author agreed on 2026-12-25 to another course of the last stage. Before, `vm` fell to 60% by the end of `tornado` and evenly to 0 by the end of `rope`, `rm` fell only to 25%, and the top moved by 2 base heights. The funnel hangs down by `1.702 vm² / g`, so it was short before it was thin. Not changed: what is drawn and in which order, the lengths of the phases, the highest values and their times, the paths, the chance of a tornado, everything up to the highest `vm`, and storms without a tornado. Compared with the version before, step by step: 1200 storms (4 hodographs, 12, 14 and 16 g/kg, 100 seeds each), 869 tornadoes, 43.5 million steps. Everything but the tornado is equal at every step, and the tornado is equal at every step up to the highest `vm`. In 536 cases the step with the highest `vm` is the first one after the true maximum, and there `vm` differs by at most 3 parts in 10 million.

What radars have measured, and what is only assumed here:

- [Bluestein et al. (2003)](https://tropical.colostate.edu/Publications/papers/Bluestein_etal_MWR2003.pdf), Bassett, Nebraska: while the funnel shrank and disappeared, the difference of the Doppler speed across the vortex was still 70 m/s, after 94 m/s at its strongest. They name other tornadoes that stayed intense in this stage. This supports the strong wind of a rope. But the radius of the strongest wind there grew a little, from 140 to 180 m. They suppose that dry air had narrowed the funnel.
- [Wood (2014)](https://ams.confex.com/ams/94Annual/webprogram/Manuscript/Paper240771/94th_AMS_Annual_Mtgs_05feb2014.VTW20140304.pdf), Newcastle and Moore, Oklahoma: after the peak both the speed and the diameter of the core fell, and the tornado ended as a thin rope.
- [French and Kingfield (2019)](https://repository.library.noaa.gov/view/noaa/20120/noaa_20120_DS1.pdf), 36 storms: before the end the vortices get weaker and fall behind the storm. The tilt gave no clear signal.

So `rm` that shrinks by itself while `vm` stays is an assumption for the picture [TUNE]. In the model the funnel can get thin only in this way, because its width follows from `rm`.

The strongest wind 10 m above the ground, without gusts, in 72 directions, m/s, before → after:

| | vm | Length of the funnel, m | Width in the middle of that, m | At `rm` | At 200 m | At 1 km |
| --- | --- | --- | --- | --- | --- | --- |
| Moderate day, 14 g/kg, seed 1, base 698 m: end of `tornado` | 37 → 55 | 234 → 526 | 341 → 341 | 53 → 73 | 53 → 73 | 46 → 52 |
| 30% of `rope` | 29 → 55 | 144 → 526 | 294 → 147 | 44 → 72 | 44 → 52 | 44 → 44 |
| 50% | 18 → 55 | 58 → 526 | 231 → 42 | 33 → 71 | 32 → 36 | 41 → 39 |
| 70% | 8 → 55 | 11 → 526 | 169 → 42 | 27 → 70 | 28 → 37 | 38 → 39 |
| 80% | 4 → 41 | 3 → 290 | 145 → 42 | 26 → 55 | 27 → 34 | 38 → 39 |
| 90% | 1 → 14 | 0 → 36 | 128 → 42 | 25 → 27 | 27 → 30 | 37 → 38 |
| Strong day, 16 g/kg, seed 2, base 512 m: end of `tornado` | 44 → 66 | 337 → 512 | 224 → 297 | 65 → 89 | 56 → 75 | 36 → 40 |
| 30% of `rope` | 35 → 66 | 207 → 512 | 193 → 134 | 54 → 89 | 44 → 46 | 34 → 34 |
| 50% | 22 → 66 | 84 → 512 | 152 → 45 | 41 → 86 | 31 → 28 | 31 → 30 |
| 70% | 10 → 66 | 16 → 512 | 111 → 45 | 27 → 85 | 23 → 28 | 29 → 30 |
| 80% | 5 → 49 | 4 → 415 | 95 → 34 | 22 → 67 | 21 → 26 | 29 → 30 |
| 90% | 1 → 17 | 0 → 51 | 84 → 34 | 18 → 34 | 20 → 22 | 28 → 29 |

With the values of task 1.4a a rope stayed dangerous until it dissolved, but only within some tens of meters. The second half of `tornado` is stronger than before everywhere near it.

### Vortex [reference]

```text
A    = 1.2564312,  x = r / rm
V(x) = vm * (1 + 1/(2A)) * (1 - exp(-A x²)) / x
F(x) = integral from x to infinity of (V/vm)² / x' dx'      table, 512 points
dp(r)= rho * vm² * F(x),  rho = 1.1,  F(0) = 1.702
```

Check: `V(1) = vm`; `F(1) = 0.796`; `F(2) = 0.244`. Exactly, `F(0) = (1 + 1/(2A))² * A * ln 2`.

The table covers `x` from 0 to 5 in equal steps and is read with linear interpolation. Beyond it the exponential no longer matters, and `F(x) = (1 + 1/(2A))² / (2x²)`. The code is in `src/storm/vortex.ts`, with the sources.

**Funnel.** Cloud exists where `vm² * F(r/rm) > g * (base - z)`. This gives the funnel radius at each height. It reaches the ground when `vm > sqrt(g * base / 1.702)`:

| base, m | vm, m/s |
| --- | --- |
| 400 | 48 |
| 600 | 59 |
| 800 | 68 |
| 1000 | 76 |

Example: base 600, vm 70, rm 100. The radius at heights 0, 200, 400, and 500 m: 64, 99, 155, and 221 m. Closer to the base the radius grows quickly; there the funnel merges into the wall cloud. At the base and above it the condition holds everywhere, and `funnelRadius` returns `Infinity`: whoever draws the funnel limits it with the radius of the wall cloud.

When `rm > 250`, add subvortices inside a radius of about `rm`, two or three at once most of the time [TUNE]. Each lives 10–20 s.

### Wind relative to the ground

Components:

1. **Background:** the hodograph. Below 50 m, a multiplier of `ln((z+0.05)/0.05) / ln(50.05/0.05)`.
2. **Inflow:** toward the mesocyclone, peaking at 12 m/s at 5 km, fading out by a height of 1.5 km [TUNE].
3. **Mesocyclone:** the vortex formula, `mesoR` 2–3 km, unchanged up to 7 km, falling to zero by 10 km.
4. **Tornado:** the tangential part follows the vortex formula. Radial: `-0.5 * V * exp(-z/60)`. Vertical: `0.7 * vm * exp(-x²) * min(1, z/100)` [TUNE].
5. **RFD:** outflow spreading from a point 2–3 km behind the mesocyclone, up to 15–35 m/s [TUNE].
6. **Gusts:** seeded noise, 15–25% of the local speed [TUNE].

Inside the tornado the background is replaced by the tornado's translation velocity: weight `exp(-(r/(3*rm))²)`. That is why the wind is stronger to the right of the direction of travel.

The code is in `src/storm/wind.ts` and `src/storm/gusts.ts`, the values in `src/config/wind.ts`. `createWindField(sounding, seed)` prepares what does not change during a run. `windFrame(field, state)` computes once per step what does not depend on the place. `windAt(frame, p, out)` and `pressureDeficitAt(frame, p)` have no memory and create no objects. What the list leaves open [TUNE]:

- **Near the ground** the multiplier applies to the wind of the sounding at 50 m, and also to the inflow, the mesocyclone, and the RFD. It does not apply to the tornado and its translation, which are at full strength at `z = 0`.
- **At the axis** everything but the tornado is replaced by the translation velocity, not only the background: also the inflow, the mesocyclone, the RFD, and the gusts. So the horizontal wind there equals `motion` exactly, gusts included, from the ground to the base. The weight is multiplied by `min(1, vm / 15)`, because `vm` starts and ends at 0 and `rm` does not. While `vm` is below 15 m/s, the axis has a mixture of `motion` and the wind of the storm.
- **Height of the tornado:** the axis goes from `pos` at the ground to `pos + topOffset` at the base, and is vertical above it. Until the rope stage it is straight. A rope bends, see task 2.6. From the base to 1 km above it `vm` falls to 0 as `1 - x² (3 - 2x)`, in the wind and in the pressure.
- **Mesocyclone:** its axis is vertical, at `pos`. From 7 to 10 km its speed falls linearly. Around a wide tornado its speed is lower by `vm * rm / mesoR`, at least 0: this part of the rotation is now in the tornado. The loss grows from nothing at `rm` = 350 m to all of it at 600 m [TUNE]. Far away both together then turn as fast as the mesocyclone did alone. The rain keeps the full `mesoV`.
- **Inflow:** `12 * 2x / (1 + x²)`, `x = r / 5000`, times `min(1, mesoV / 20)`: no mesocyclone, no inflow. With height it falls as `1 - x² (3 - 2x)`.
- **RFD:** "behind" is opposite to `motion`. The air spreads from a point 2.5 km behind the center with the speed `rfd * peak * x * exp((1 - x²) / 2)`, `x = r / 2000`, and ends at a height of 1 km. `peak` is drawn for each cycle, evenly from 15 to 35 m/s. Below 1 m/s of `motion` the point moves to the center.
- **Gusts:** two horizontal components, each a smooth noise with independent values 100 m apart, times the local horizontal speed. Their root mean square is 20% of that speed, from 16 to 23% depending on the height within a cell of the noise; single gusts reach about 50%. The pattern moves with the wind of the sounding at 50 m and sinks at 3 m/s. The random values are computed once for a run and repeat after 6.4 km (1.6 km vertically), so the GPU can read them from a texture.
- **Subvortices:** only while `rm` is above 250 m, with their full speed from 350 m on. In every interval of 5 s since the start of the storm one is born, up to 2 s after its beginning. It lives 10 to 20 s, grows in the first quarter of its life and gets weak in the last 35%. Each draws its own numbers: the highest speed, 0.4 to 0.7 `vm`, the radius, 0.08 to 0.16 `rm`, the distance from the axis at its birth, 0.7 to 1 `rm`, and how much closer to the axis it dies, from -0.05 to 0.25 `rm`. The next one is born a quarter to half a turn farther on. It goes counterclockwise with 0.7 of the speed that the vortex formula gives for the air there. Each is a small tornado, with the radial and vertical wind as well. Nothing is remembered: the state follows from the time, the seed and the cycle, so a jump in time gives the same as playing. For the measurements see section 10, task 2.13.
  - **Rotation:** the tornado loses `sum(vm_s * rm_s) / rm` of its speed, so far away all together turn as fast as the tornado alone, and on its ring the mean speed changes by less than 12%.
  - **At the axis** their winds do not cancel out. What they make there is left out with the weight `exp(-(r / (0.4 rm))²)`, so that the axis still moves with `motion` exactly.
- **Pressure:** the sum of the deficits of the tornado, with its whole `vm`, and its subvortices. The mesocyclone is not included, so the funnel of `funnelRadius` agrees with it as long as there are no subvortices.
- **Randomness:** the stream `gusts` for the noise, `wind` for the RFD and `subvortices` for these, all through `randomAt`. `StormState.cycle` tells the cycles apart.

### Precipitation

The working scheme is in `reference/precip_reference.py`, the expected look in `precip_reference.png`. Particles start at a height of 4.5–11 km. Above 4 km they fall as ice (`1 + 1.1*D` m/s), below that as rain. Hail falls at a speed of `4.5*sqrt(D)`, with `D` in millimeters.

What the scheme gives: a forward flank elongated to the northeast that changes with the wind shear.

What it does **not** give: a hook and a precipitation-free zone under the updraft. Add them as follows [TUNE]:

- forbid fallout inside a circle with a radius of about 2.5 km around the mesocyclone, on the inflow side;
- add a second particle source to the northwest of the mesocyclone at a height of 2–4 km. The mesocyclone and the RFD wrap it around;
- tie the strength of the second source to `rfd`.

The precipitation map is computed in a separate thread in parts and stored in storm coordinates: 128×128×16 cells. It is used by the radar, the picture, the sound, and the traction model.

The code is in `src/storm/precipitation.ts` and `src/storm/reflectivity.ts`, the values in `src/config/precipitation.ts`. `createStorm` in `src/storm/storm.ts` joins it with the phases and the wind. What the list leaves open [TUNE]:

- **Directions:** "the inflow side" is where the low-level air comes from: opposite to the mean wind of the sounding from 0 to 2 km relative to the storm. All sources are placed relative to it, not to `motion`. On the generated days it is 17 to 49° south of east. The forward flank points 50° to the left of `motion` on the weak day and 15° to the right on the extreme day, so a hook placed relative to `motion` would start in the core on the weak day.
- **Main source:** a disc with a radius of 4.5 km, 6.5 km to the left of the inflow and 1.5 km ahead. In the reference it is a ring around the center, and then rain surrounds the updraft on all sides. Hail starts in the same place within 2.5 km, with 5 to 45 mm.
- **Hook source:** 2.8 km from the center on the rear side, with a radius of 1 km and drops of 1.5 to 3.5 mm. On the generated days this is northwest to north-northwest. Its amount is proportional to `rfd`.
- **Updraft:** 40 m/s in the middle, as in the reference, only for the particles. Nothing falls inside a circle with a radius of 2.5 km, whose center is 1 km from the mesocyclone toward the inflow. Over the next 1 km and from 8 to 11 km of height the precipitation returns smoothly.
- **Wind for the particles:** that of the storm without the tornado and the gusts (`stormWindAt`), relative to the motion of the day. The shift of the mesocyclone to a new cycle is left out, because it lasts less than the fall of a particle.
- **Map:** 600 m between the cells and 750 m between the levels, from 23 km west to 53 km east and from 28 km south to 48 km north of the mesocyclone. Over the last 3 km the precipitation fades out. Between the cells it is linear.
- **Rain** is the flow of water downward through each level. The amount of the source, 3600 t/s, gives peaks of 94 to 122 mm/h near the ground. The aim was about 100 mm/h, the limit above which the [American radars](https://www.weather.gov/tae/research-zrpaper) take an echo for hail. Gauges have measured [more than 300 mm/h](https://doi.org/10.1175/1525-7541%282001%29002%3C0469:ERAFFS%3E2.0.CO;2) for 1 to 5 minutes in a supercell (known from a search summary of the abstract; the paper itself was not available to read).
- **Hail** is the mean diameter by mass, up to 35 mm. It goes to 0 where little ice falls.
- **Strength:** `x² (3 - 2x)` of `mesoV / 10`, at most 1. So precipitation grows in `tower`, stays between two cycles, and fades in the last `decay`. Without an LFC `mesoV` stays 0, and there is no precipitation at all.
- **Time:** there is a map for every full minute, and between two of them the precipitation is a linear blend. A map depends only on the day, the seed, and `mesoV`, `mesoR`, `rfd`, `motion`, and `cycle` at its time, so a jump gives the same result as playing. The storm runs a second copy of the phases ahead to know the next state.
- **Parts:** 232, one per step of the storm while somebody asks for precipitation. If nobody does, no maps are computed. After a jump the first `precipAt` computes two maps at once, which takes about 0.1 s. The scene leaves this to a separate thread, section 10, task 2.1.
- **Particles:** 9000 for rain, 600 for hail, and 1200 for the hook, with different weights. They are evenly spread by an additive recurrence, moved by the stream `precipitation`, and the same for all maps of a run. The result is smoothed with a standard deviation of 1.3 cells.
- **Reflectivity:** `reflectivity(rain, hail)` adds `Z = 300 R^1.4`, at most 53 dBZ, and `Z = 0.19 * 720 * 200 * (D/7)^2.89` for hail, at most 70 dBZ. The second follows from the size distributions in [Carlin and Ryzhkov (2013)](https://ams.confex.com/ams/36Radar/webprogram/Manuscript/Paper228617/extended%20abstract.pdf). Without precipitation it is -32 dBZ.

Checks 500 m above the ground, on the four generated days with `mesoV` 25 m/s, `mesoR` 2500 m, and seed 1. The limits were set before the values were tuned:

| Check | Limit | weak | moderate | strong | extreme |
| --- | --- | --- | --- | --- | --- |
| Axis of the flank against the wind at 4–10 km relative to the storm | 25° | 10° | 0° | 2° | 3° |
| Length of the flank over its width | 1.3 | 1.9 | 2.9 | 3.5 | 3.5 |
| Rain under the updraft on the inflow side, share of the peak | 10% | 3.9% | 2.1% | 2.0% | 2.3% |
| Weakest echo of the hook from west to south, 2–7 km from the center | 35 dBZ | 38 | 37 | 36 | 36 |
| How much weaker it is with `rfd = 0`, southwest to south, at least | 15 dB | 29 | 53 | 68 | 23 |
| How much weaker the echo is toward the inflow, up to 10 km | 15 dB | 21 | 25 | 33 | 43 |

How far the hook reaches depends on `mesoV`, because the drops need about 4 to 12 minutes to fall. Over all `mesoR` and four cycles, an echo of 35 dBZ reaches from the west to 38–6° before south at 20 m/s, to between 12° before and 15° past south at 25 m/s, and to 4–32° past south at 30 m/s. So with 20 m/s the echo exactly south is only 20 to 33 dBZ, below the limit of the table.

## 6. Radar

- One volume scan every 4.6 minutes. The player sees the start of the previous scan and its time.
- Beam height: `h = r²/(2 * 4/3 * 6371000) + r*sin(0.5°)`. At 20, 60, and 100 km this is 198, 735, and 1461 m.
- Velocity: the projection of the wind onto the beam. Reflectivity: from the precipitation map.

## 7. Vehicle [TUNE]

Initial values for a pickup truck: mass 2300 kg, side area 8 m², coefficient 1.1, center of mass 0.95 m, track width 1.7 m.

Estimate for a crosswind on a stationary vehicle, lift not included:

- sliding on wet dirt (friction 0.3) from 37 m/s;
- sliding on wet asphalt (0.6) from 53 m/s;
- rollover from 65 m/s.

A real vehicle is more vulnerable because of lift and gusts.

## 8. Stage 0 tasks

| No. | Task | Done when |
| --- | --- | --- |
| 0.1 | Project, strict TypeScript, linter, vitest, CI | All checks run with a single command |
| 0.2 | Dependency direction rule | Importing three in `storm` fails the check |
| 0.3 | Scene: a plane, a single-color sky, a free camera, WebGPU and `forceWebGL` | Playwright takes a screenshot in fallback mode |
| 0.4 | Debug panel and pass timings | Frame time, seed, and the selected mode are visible |
| 0.5 | Benchmark page: a 30-second flyover, JSON report | The author runs it on his machine and sends the file |

Hosting for the link: GitHub Pages, deployed from CI on every push to `main`: https://alekseipodolski.github.io/stormchaser/. For now CI only builds the page. The tests run locally, see "Which tests to run" (the author's decisions of 2026-12-24 and 2026-12-25).

The scene tries WebGPU first and falls back to WebGL 2; `?renderer=webgl` forces WebGL 2. The browser tests in `tests/browser` are part of `bun run check` and need Chromium once: `bunx --bun playwright install chromium`. They draw with SwiftShader, a software renderer, and compare the pictures with `scene.png` (from 25 m over the middle of the scene) and `flyover.png` (the middle of the benchmark flight) in `tests/browser`; after an intended change run `bun run test:browser --update-snapshots` and look at the new files. They say nothing about speed or about a real GPU.

**Which tests to run,** agreed with the author on 2026-12-25:

| Set | When | What |
| --- | --- | --- |
| Critical, `bun run critical`, about half a minute | Every task, and before every push | Types, lint, the unit tests without the slow files (the list in `test:critical` in `package.json`), with `golden.json` and the rules of the storm among them, and the browser tests with the tag `@critical`: the scene on WebGPU and on WebGL 2, the cloud and the tornado in a picture, the same wind and funnel on the CPU and the GPU, the storm in the worker |
| By topic | When the task touches it, on top of the critical ones | Sky and clouds: `cloud`, `cumulus`, `cirrus`, `exposure` and the browser files `cloud`, `sky`, `storm-nodes`. Storm and tornado: `phases`, `playback`, `precipitation`, `lightning`, `rope`, `benchmark-storm` and the browser file `storm-nodes`. Field: `waves` and the browser files `grass`, `scene`. Viewer, player and benchmark: the files with these names, unit and browser |
| All, one after the other: `bun run typecheck && bun run lint && bun run test`, about a minute, then `bun run test:browser --workers=2`, 15.7 minutes for 112 tests on 2026-12-28. `bun run check` does the same with 8 processes on the M4 Max, which is too much: two already keep it busy. The slowest test, `storm-nodes.spec.ts:179`, then took 108 to 162 s of its 180 s, so on a busy computer it can run out of time without a fault | At a milestone: the end of a stage, a decision point of the plan, a new version of three.js or another library, before other people get the game. Also now and then when the computer is free | Everything, also the copies on WebGL 2, five days of weather and rare errors |

One file: `bun run test rope`, which runs every file with this in its path, `bun run test:browser cloud`, which also builds. A change of documents alone needs no tests. The price: an error in WebGL 2 or in rare weather is found later and among more changes.

Address parameters, which can be combined:

| Parameter | Meaning |
| --- | --- |
| `renderer=webgl` | Forces WebGL 2 |
| `seed=42` | Seed of the run, an integer from 0 to 4294967295. Without it, or with a wrong value, the seed is 1 |
| `panel=off` | Opens the page with nothing over the picture, also no "Show controls". The P key shows and hides the player |
| `flyover=0.5` | Starts the camera at this point of the benchmark flight, 0 to 1 |
| `date=2016-05-21` | Date in Kansas for the position of the sun. Without it, or with a date that does not exist, the one shown here, a day with a full moon (the author, 2026-12-27). The sounding is that of 24 May and does not change with it |
| `time=18:30` | Civil time in Kansas, 00:00 to 23:59, with daylight saving time when it is in force. Without it 18:30 |
| `camera=0,0,10000,270,-5` | Puts the camera at a place: east, north and up in m, heading clockwise from north and pitch in degrees. Goes before `flyover`. Without both, it stands at eye level, 1.7 m (`eyeLevel`), near the middle of the scene and looks at the storm 5 km away (the author, 2026-12-28); before that it was 25 m up |
| `storm=1200` | Begins at this second of the storm, 0 to 28800. Without it, at 480 s, when there is noticeable wind at the start of the scene |
| `pause` | The storm stands still, and with it the grass. The browser tests use it for pictures |
| `wind=25` | An even wind of this speed in m/s with gusts, instead of the wind of the storm |
| `ratio=2` | Draws at most 2 pixels for each of the page along a side instead of 1.5, for a sharper picture on a Retina screen. The settings change it without a reload. Without it, or with another number, 1.5 (the author, 2026-12-27) |
| `calm=0`, `calm=1` | All rays of the cloud in every frame, or fewer in calm parts of the picture, see "Fewer rays in calm tiles" in section 10. The settings change it without a reload. Without it, as in `cloudDrawing.calm.isOn` |
| `look=clean` | The clean picture. Without it, or with `look=footage`, the picture as from a video camera, see "Look footage" in section 10 |
| `lines=720`, `480`, `full` | Rows of the whole scene, which the browser enlarges to the window. Without it, 720, and with `look=clean` `full`, as many as `ratio` allows |
| `noise=0` to `2`, `lens=0` to `2`, `evening=0` | Not with `look=clean`: times the chosen noise, times the chosen softness of the lens, no exposure of the evening. The settings change these, `look` and `lines` without a reload |
| `grass=0.5` | Share of the blades of grass, 0 to 1. The browser tests that are not about the picture use 0, because their software renderer needs most of its time for the blades |
| `cloud=0` | No cloud and no shadow of it. The browser tests that are not about the cloud use it for the same reason. Works in the benchmark too |
| `grid` | Draws lines every 1, 10, 100 and 1000 m on the ground |
| `benchmark` | Opens the benchmark instead of the scene. Only `renderer` and `seconds` work together with it |
| `viewer` | Opens the storm viewer of task 1.9 instead of the scene. Only `seed`, `rain` and two of its own work together with it, which the button of the game writes when they differ from the usual day: `moisture=14.5`, g/kg, and `wind=-2,6,8,14`, the values `u0`, `v0`, `L`, `S` of section 4 in m/s. A value past the sliders does not count |
| `seconds=2` | With `benchmark`: flies the same path in less than 30 s, to try the page out. The report is marked `shortened` |

Times come from `FrameTimer` in `src/render/timing.ts`, one record per frame. GPU time is measured with `timestamp-query` on WebGPU and `EXT_disjoint_timer_query_webgl2` on WebGL 2. Without them it is `null`, never CPU time. Passes may overlap on the GPU, so their WebGPU times do not have to add up to the time of the frame.

Benchmark: https://alekseipodolski.github.io/stormchaser/?benchmark, also linked from the settings of the player, under Dev. After a click on Start it estimates the refresh rate from empty frames, flies the path once in 3 s as a warm-up, then flies it again in 30 s and measures. The camera position depends only on the time since the start. The drawing buffer is always 1920×1080 physical pixels, scaled to the window. The values are in `src/config/benchmark.ts`.

The JSON report is built in `src/debug/benchmark-report.ts` and is only downloaded or copied, never sent. It contains the build commit, date, backend, adapter, browser, drawing buffer size, refresh rate, timer methods with their observed steps, and the mean, median, 95th and 99th percentile and maximum of the frame interval and of the CPU and GPU time of each pass. After these come the raw values of every frame. A pass has a budget in the report only if its name is in the frame budget table of `docs/PLAN.md`. The frame interval cannot show the cost of a frame that fits into one refresh of the display; the pass times can.

There is no report if the tab was hidden, the window was resized or zoomed, or the graphics device was lost or reported an error during the run.

## 9. Stage 1 tasks

| No. | Task | Done when |
| --- | --- | --- |
| 1.1 | Seeded random number generator, integer-based | The first 1000 values match in the unit tests and the browser |
| 1.2 | Profile, moisture, parcel ascent | The `thermo` block from `golden.json` is within tolerance |
| 1.3 | Hodograph, Bunkers, SRH, STP | The `wind` block is within tolerance |
| 1.4 | Vortex, pressure, funnel radius | The `vortex`, `funnel`, `funnelShape` blocks are within tolerance |
| 1.5 | Reading [Iowa State](https://mesonet.agron.iastate.edu/archive/raob) soundings | 20 soundings checked against MetPy within the plan's criterion |
| 1.6 | Storm phases | One seed gives one course of events. Over 10,000 seeds the share of tornadoes differs from the formula by no more than 2 percentage points |
| 1.7 | Wind | Tests: stronger to the right of the direction of travel, velocity at the vortex center equals its motion, no discontinuities in the field |
| 1.8 | Precipitation with a hook | The forward flank is elongated downwind, it is clear under the updraft, the hook is visible on the map |
| 1.9 | 2D viewer | Radar, wind, and the tornado path with time scrubbing |

**The viewer** is at https://alekseipodolski.github.io/stormchaser/?viewer, also behind the button "Storm viewer" in the settings of the player, at the end of the tab Storm. The button opens a new tab with the storm that the game has at that moment, not the one of the address of the game (`viewerLink` and `viewedRun` in `src/game/player/link.ts`). It shows one storm from above, north up. The code is in `src/debug/viewer.ts` and the files it imports, the values are in `src/config/viewer.ts`.

- **Everything on the map belongs to one moment and one height above the ground**, which the page names. The storm does not step until a picture is complete. Jumping back plays the storm again from the start, so a moment looks the same however it was reached.
- **Reflectivity** comes straight from the precipitation of the model, in the usual colors of the US weather service. It has no delay, no beam height, and no beam width; those belong to section 6 and stage 3. The dotted square is the edge of the precipitation map; outside it there is never an echo.
- **Radial velocity** is the horizontal wind along the line from a radar. The radar stands 50 km south of the middle of the path and can be moved. The beam height is not included either.
- **Each cell of 4 pixels** is one value at its center, not a mean. Gusts smaller than a cell therefore look like grain in a wide view.
- **The time line** is found by playing the phases once (`buildTimeline`). A phase or a tornado is found up to 1 s after it began. A run is cut off after 8 hours, and the page says so.
- **The funnel** is `funnelRadius` at the chosen height, without subvortices. The dashed circle has the radius `rm`.

The soundings have speed in knots and height above sea level, and gaps are common. Convert the units, subtract the station elevation, and discard incomplete soundings with a message. Check the archive's terms of use before publishing the data in the game.

In task 1.5, use well-known days with severe storms as well as ordinary days. Decided by the author on 2026-12-24, at 00 UTC, the evening of the day before in local time:

- **Days with strong tornadoes:** KTOP 2003-05-05, KABR 2003-06-25, KOAX 2004-05-23, KDDC 2007-05-05, KSGF 2011-05-23, KDDC 2012-04-15, KOUN 2013-05-21, KOUN 2013-06-01, KOAX 2014-06-17, KDDC 2016-05-25.
- **Ordinary days:** KDDC and KTOP on May 15 of 2014, 2015, 2017, 2018, and 2019.
- **Spares,** in this order, only for a sounding that is missing or incomplete: KDDC 2008-05-24, KDDC 2013-05-19, KTOP 2019-05-29, KOUN 2010-05-11.
- **Tolerance:** CAPE 5% or 25 J/kg and SRH 5% or 5 m²/s², whichever is larger; LCL 50 m; storm motion 1 m/s.
- **CAPE** is compared with the whole positive area of MetPy's parcel curve above the LCL, the definition of section 4, and not with the result of `cape_cin`. Decided after the first comparison, for the reason below.

KDDC 2016-05-25 at 00 UTC is not in the archive. In its place is the sounding of 19 UTC on May 24, five hours earlier, which the author downloaded by hand. The first two spares are in use, because KOUN 2013-06-01 ends at 10.4 km and KTOP 2018-05-15 at 9.0 km, where the parcel still rises. A second download of KTOP gave the same short file.

**Result:** all 20 days are within the tolerance. The result of `cape_cin` itself is outside it on three of them:

| Day | CAPE, ours | MetPy `cape_cin` | MetPy, whole area above the LCL |
| --- | --- | --- | --- |
| KDDC 2014-05-15 | 183 | 147 | 182 |
| KTOP 2014-05-15 | 185 | 159 | 190 |
| KTOP 2015-05-15 | 1058 | 948 | 1033 |

On these days the parcel curves agree within 0.1 K at every level up to EL. The difference is where `cape_cin` of MetPy 1.7.1 starts to add up. In 2014 the parcel already rises at the LCL, so the LFC is the LCL and not a crossing of the curves; `cape_cin` then starts at the next reported level, about 500 m higher. In 2015 the parcel rises from the LCL to 2.3 km, is held back by a weak cap, and rises again from 2.7 km; `cape_cin` starts at 2.7 km. The last column is the positive area of MetPy's own curve from the LCL up, `capeFromLcl` in the reference.

Stop after stage 1. The author looks at the 2D viewer and decides whether the storm resembles a real one.

## 10. Stage 2 tasks

Proposed on 2026-12-24. The times are the frame budget of `docs/PLAN.md` at 1920×1080. They are goals, not measurements.

| No. | Task | Done when |
| --- | --- | --- |
| 2.1 | The storm in a separate thread, wind and precipitation on the GPU | The CPU and the GPU give the same wind at the same points, within a tolerance set before the comparison. A jump in time does not block the page |
| 2.2 | Sky and sun by date and time in Kansas | The position of the sun agrees with published data. There are pictures of morning, noon, and sunset |
| 2.3 | Shape of the cloud: tower, base, anvil, wall cloud, RFD clear slot | Tests without graphics: the base is at the LCL, the anvil at the EL, the clear slot opens with `rfd` |
| 2.4 | Drawing the cloud with light and shadows | The time of the pass is measured, goal 5 ms |
| 2.5 | Field and grass in the wind, cloud shadows | The grass bends with the shared wind. Goals: 2 ms for the ground, 1.5 ms for the grass |
| 2.6 | Funnel, dust, rope stage | The funnel has the shape calculated in task 1.4, goal 2 ms |
| 2.7 | Rain curtains, hail, lightning | Rain is seen where the radar shows it. The same seed gives the same lightning. Goal 1 ms |
| 2.8 | Everything in one scene: time scrubbing in 3D | The two quality levels, which were a part of this task, moved to stage 6 on 2026-12-25. They must not change the storm, and the simple one must also work on WebGL 2 |
| 2.11 | Rare wide tornadoes | 10 to 15% have more than 1 km between the strongest winds, at most 1.5 km. All others keep their speed and width. No seam at the wall cloud |
| 2.9 | Measurements and pictures for acceptance | There is a speed report from each Mac and 10 pictures without labels, in which the base, wall cloud, RFD, and rain core have to be recognized |
| 2.10 | Small cumulus around the storm, with shadows on the field | Base and amount follow the moisture of the day, the seed gives the rest. The storm holds them down near it. The author accepts the look. The cloud pass takes at most 7 ms |
| 2.12 | Cirrus: a thin veil of ice cloud around the storm | Height and direction come from the sounding, the rest from the seed. The author accepts the look. Goal: at most 0.2 ms |
| 2.17 | Wheat of late May, with waves of the wind | Waves run over the wheat with the wind of the storm, near and far, and the danger for the player stays as it was. The author accepts the look. Goals of 2.5: 1.5 ms for the grass, 2 ms for the ground |

**Order:**

1. In parallel: 2.1, 2.2, 2.3, and the ground with grass from 2.5. The wind and the cloud shadows are connected to it later.
2. 2.4, then a stop: the author sees the pictures and the measurements. If the pass takes more than 7 ms, the cloud is simplified first, as in the risks of the plan.
3. In parallel: 2.6 and 2.7.
4. 2.8, then 2.9.

**The sky** is our own code, without a new library, decided by the author on 2026-12-24. Task 2.2 begins with a comparison of published methods. The choice, the reason, and the sources are written down here.

**The whole frame, 2026-12-26,** commit b0fca32, M4 Max (40 GPU cores, on the charger), headless Chromium 161, WebGPU. GPU time from the start of the first pass to the end of the last, page at 60 Hz, median / 95% / worst:

- Benchmark flight, 3 times 30 s: 7.9 / 11.7 / 24.2 ms at 1920×1080, 9.3 / 12.8 / 18.4 ms at 3456×2234, which is the full built-in display.
- Over 16.7 ms: 1 of 5403 frames at 1920×1080, the first after the warm-up; 5 of 5403 at 3456×2234, all in one flight.
- Still views, seed 1 from 3 and 1.5 km, seed 383 by day and at dusk: medians 7.3 to 7.5 ms and 9.4 to 10.7 ms, worst 13.6 and 15.3 ms.
- Without the limit of the refresh rate, still views, 20 frames in a row: medians 5.4 to 6.8 ms and 7.7 to 9.6 ms.
- The same flight without that limit: median 3.5 to 3.6 ms and 6.8 to 8.9 ms between frames; the slowest second had a mean of 7.8 ms and 12.8 to 16.1 ms. Single gaps reached 33 and 51 ms, cause not found.
- The cloud takes the most: without cloud and rain the median of that flight is 0.7 and 2.2 ms. The pass times of the report overlap and must not be added up.
- Not checked: a real display, a person looking, 120 Hz, battery, long load, other browsers and Macs.

**The same after tasks 2.26 to 2.28, 2026-12-26,** commit 97ec0bb against b0fca32, in turn, measured in the same way, GPU busy with nothing else. Tail cloud, dust and wheat on every field cost nothing that can be told from the noise:

| Benchmark flight, 30 s, whole frame on the GPU | Median | 95% | Worst |
| --- | --- | --- | --- |
| 1920×1080, before, one flight | 8.3 ms | 12.3 ms | 21.3 ms |
| 1920×1080, now, two flights | 8.1 and 8.3 ms | 11.9 and 12.3 ms | 19.8 and 14.8 ms |
| 3456×2234, before, one flight | 9.1 ms | 12.6 ms | 14.8 ms |
| 3456×2234, now, two flights | 8.9 and 8.9 ms | 12.5 and 12.9 ms | 15.3 and 17.3 ms |

- Over 16.7 ms now: 2 of 7204 frames, each the first of its flight. No interval between two frames was over 20 ms.
- Still views, 20 frames in a row, 1920×1080, before and now: 5.71 and 5.66 ms near the tornado, 6.80 and 6.75 ms from 1.5 km, 5.40 and 5.46 ms at a wide one, 6.21 and 6.18 ms at dusk.
- Not checked: as above.

**Safari, task 2.29, 2026-12-26.** In Safari 27.2 the page said "The graphics device reported an error", and the light in the cloud was missing. [WGSL](https://www.w3.org/TR/WGSL/#limits) allows a shader 8192 bytes of variables in the private address space, where three.js puts those of the main function. The shader "light of the cloud" had 8424, because the way through the cloud was written out for each of 13 directions. Safari refuses that, Chromium does not check it. Now this is a function of its own (`thicknessOnWay` in `src/render/cloud-light.ts`), and 1612 bytes are left. One loop over the directions was tried first and cost 2 ms a frame.

- The pictures are those of before: in four views at most 0.05% of the pixels differ by more than 1 of 255. Still views, 40 frames in a row, before and now: 5.61 and 5.66 ms near the tornado, 6.15 and 6.20 ms at dusk.
- The next largest is "cloud rays" with 7932 bytes: there is little room for more in it. `tests/browser/shader-limits.spec.ts` adds the bytes up for every shader.
- Checked in WebKit of macOS 27.2 on the M4 Max, in a window of an own small program and not in Safari itself: no error, the same picture. The first visit shows the storm after 12 s, later ones after 2.4 s, because the shaders are kept; it was the same before. In Chromium it takes 1.7 s. Not checked: the frame time in Safari, and other Macs.

**Speed on each Mac [TUNE]:** All Macs are measured with the only level there is, the full one. Since 2026-12-26 this is a check outside the stages, no stage waits for it. The goals for the simple one wait for stage 6: the M4 Max draws the full quality in 16.7 ms per frame, the MacBook Air M2 the simple one in 33 ms. The MacBook Air M5 is measured with both, to see which one suits it. The Air has no fan and slows down when it gets hot, so in task 2.9 it is also measured after several minutes of load, not only in the 30 s of the benchmark.

The 16-inch MacBook Pro of 2019 has an AMD graphics card and a weaker one inside the Intel processor. It is the only machine here without an Apple GPU, so it also shows errors that Apple GPUs hide. It has no goal in ms yet: it is measured with both levels. The benchmark report names the adapter, and only a report with the AMD card counts. Task 2.8 makes sure that the game asks the browser for the fast card. The same seed is compared between this Mac and the M4 Max too, because their processors differ.

**Who judges the sky.** The author knows no meteorologists, so there are three steps:

1. **Reference photos.** Real supercells from public domain material of NOAA, with captions that name the base, wall cloud, RFD, and rain core. The picture is compared with them during the work. Sources go to `docs/ATTRIBUTION.md`.
2. **Blind test.** The author learns from a part of the photos and the spotter guide of the weather service, checks himself on the rest, and then labels our pictures. An agent that has not seen the project does the same. Its answers are only a hint.
3. **Storm chasers.** The agent prepares a draft of a post with the 10 pictures without labels. Only the author publishes it.

Only the third step can meet the criterion of the plan, 8 cases out of 10. Since 2026-12-26 this is a check outside the stages: no stage waits for it, and without answers it is reported as not checked.

### Task 2.1: the storm in a thread and on the GPU

**Where the code is.** No dependency rule had to change.

| File | What it does |
| --- | --- |
| `src/storm/playback.ts` | Plays `createStorm` in slices for requests of the page. Needs no browser, so the unit tests cover it |
| `src/storm/moment.ts` | `StormMoment`, what the page knows about the storm, and the state between two steps |
| `src/game/storm-worker.ts`, `storm-client.ts` | The worker and its client. They are in `game`, because the simulation may not use the clock of the browser, and because the sound and the vehicle need the storm as well as the picture |
| `src/render/storm-nodes.ts`, `wind-nodes.ts` | Wind, pressure and precipitation for shaders |

**Use:**

```ts
const storm = new StormClient((message) => { /* the storm cannot be calculated */ });
storm.start(run);                       // { seed, day }; the day is generated or a Sounding
storm.playing = true;
storm.speed = 10;                       // s of the storm per second
storm.seek(3600);                       // s, forward or back

const nodes = createStormNodes();       // one for the scene
view.onFrame((dt) => {
  const moment = storm.update(dt);      // null until the first run has arrived
  if (moment) nodes.update(moment);     // moment.state is a StormState, moment.run.indices are the DayIndices
});

nodes.windAt(positionWorld)             // vec3, m/s, in the axes of the scene: x = east, y = up, z = minus north
nodes.pressureDeficitAt(positionWorld)  // float, Pa
nodes.precipAt(positionWorld)           // vec2: rain, mm/h, and diameter of hail, mm
```

On the page `windAt(windFrame(moment.run.wind, moment.state), p, out)` gives the same wind on the CPU.

- **Time:** the page has the clock, and the worker stays half a second of real time ahead of it. If the worker is late, the storm plays more slowly. The page never waits and never guesses a state.
- **Between two steps** the state is a linear blend. The phase, its progress, the cycle, and the presence of a tornado change only at the step. The place, the speeds and the radii have no jumps there and always move on.
- **Jumps:** until a jump is calculated, `update` gives the moment before it, and `seeking` is true. Every jump has a number, the answers carry it, and the client drops those of older jumps. The worker looks for a new request every 20 ms, but the two maps after a jump, about 0.1 s, are not divided. If somebody drags a slider faster than this, the picture changes only when the slider rests.
- **Rain maps:** both maps of a minute are in one texture with four channels, so rain and hail cost one read. The worker packs them as half floats.
- **Precision:** the CPU subtracts the zero point of the scene with 64 bits before anything goes to the GPU. `nodes.update(moment, origin)` takes the point of the storm's coordinates that lies at that zero point; without it that is the start of the storm. A place 30 km from the zero point is known to 2 mm. A scene that goes much farther has to move its zero point along.
- **Reads:** `windAt` reads two values of a table and one filtered value of the gusts, `precipAt` one filtered value. The cost on a GPU has not been measured.

**A jump over an hour** while the page draws: the longest time without a free moment on the main thread was 6 ms forward and 6 ms back, on an M4 Max with other work running. The new moment came after 0.06 to 0.2 s. The test fails from 50 ms on, where browsers begin to call a task [long](https://www.w3.org/TR/longtasks-1/).

**Comparison of the CPU and the GPU,** `tests/browser/storm-nodes.spec.ts`. The tolerance was set and committed before the first comparison; the reasons are in `tests/helpers/gpu-tolerance.ts`. There are 92,584 points in 36 states: the four generated days, all six phases, tornadoes with `rm` of 30 and 500 m and 2 to 4 subvortices, and a storm more than 100 km from its start. The points lie on the axis and from 0.01 to 20 `rm` around it, at the ground and up to 16 km, and up to 100 km away.

| Quantity | Tolerance | Largest difference, SwiftShader | Largest difference, M4 Max |
| --- | --- | --- | --- |
| Wind, m/s | 0.05 + 1% | 0.005 | 0.088 |
| Pressure, Pa | 1 + 0.5% | 0.31 | 0.50 |
| Rain, mm/h | 0.3 + 1% | 0.02 | 0.10 |
| Hail, mm | 0.1 + 1% | 0.009 | 0.036 |

No point uses more than 30% of what is allowed. WebGPU and WebGL 2 give the same largest differences. The run on the real GPU was made by hand; the test suite uses SwiftShader. The real GPU differs more, because its texture filter has only 256 steps between two cells.
### 2.43 The first seconds of the page

**Shaders in the background,** `src/render/shader-warm-up.ts`. A browser builds a pipeline when it is drawn for the first time, one after the other, and Chrome shows no picture of the page meanwhile, not even an animation in CSS. So `createView` first draws a frame that is only recorded: which object, camera and target each `renderer.render` gets. `compileAsync` of three.js builds the shaders for all of them at the same time, while the page goes on. This happens twice: for the field while the storm calculates, and for the cloud, the weather and everything that is hidden at first with the first moment of the storm. Until then the canvas stays empty, and `View.isReady` is false. The frames after that are the same as without it.

- What is drawn only once, such as the picture of the sky, remembers the recorded frame as drawn. `startOver()` makes it forget that. A new part of the picture that keeps such a memory needs one too.
- `compileAsync` of three.js 0.188 takes the depth buffer of the canvas also for a target without one, and then nothing it builds is used. `buildShaders` sets the right one for the time of the call. Look at this again with every new version of three.js.
- Two things are still built when they are drawn: the last step to the canvas, and, without the look footage, the scene drawn straight to the canvas.
- If the storm cannot be calculated, the canvas stays empty behind the message, and "Show controls" comes at once, so that one can choose another storm.

**How far the loading is,** `src/game/boot-signals.ts`. `BootSignals` tells which steps are done: the scene, the first moment of the storm, the shaders built out of those known, the first picture. The number of shaders grows once, when the storm arrives, so it is no percentage. `isRunning`, and the promise `running`, say that the picture really runs: the storm is there and `boot.frames` frames in a row came no more than `boot.longest` apart. `#app[data-boot]` is `loading` and then `running`, and `?boot` writes every step into the console. The loading is over (`loadingOver`) with `running`, and at the latest `boot.slow` after the first picture, because a slow computer never draws so many frames in time.

**The loading screen,** `src/game/loading`, values in `src/config/loading.ts`: a camera that begins to play. Chosen by the author on 2026-12-28 from sketches of the visual designer.

- A blue ground without words, a triangle that blinks once a second, a row of 20 rectangles, and time and day of the game as in the address, without a year. All signs are drawn from square points of 3 px, 2 px in a window narrower than 760 px, each a whole number of pixels of the screen. The triangle is a table in `signs.ts`.
- `early.ts` makes them before the code of the game is there: `vite.config.ts` writes it with its imports into `index.html`, about 4 kB. If the code cannot be loaded, it says so.
- The row is a `progressbar` and moves only with finished steps: code 1, scene 2, storm 3, shaders 12, first picture 2. The shaders count against a fixed 37, because the real number grows when the storm arrives and the row would go back.
- When the loading is over the blue breaks up in 0.83 s, course A6 of the sketches: bands of rows, first as squares of the picture, some lying aside, from a grid like that of a DV tape. `course.ts` has the pattern, always the same one, because its flashes were counted; a test holds it by a checksum. The squares come from one copy of the first picture, taken in the frame that draws it, and from two small ones made of it. The game runs below.
- Triangle and date stay over the storm until 1.4 s with a soft shade under them, and at 1.5 s "Show controls" comes. A key or a click ends the effect at once, and the game gets it too.
- With reduced motion nothing blinks and the blue fades in 0.3 s. The clean look has a dark ground and only the row. With `panel=off`, in the viewer and in the benchmark there is no loading screen. Every message about an error takes it away at once.

### 2.2 Sky and sun

**Comparison of the methods.** Read: the papers of [Bruneton and Neyret (2008)](https://inria.hal.science/inria-00288758) and [Hillaire (2020)](https://sebh.github.io/publications/egsr2020.pdf), the code of [Bruneton (2017)](https://github.com/ebruneton/precomputed_atmospheric_scattering) (BSD, 3 clauses) and of [Hillaire](https://github.com/sebh/UnrealEngineSkyAtmosphere) (MIT). The numbers are theirs, on their graphics cards.

| | Bruneton and Neyret, 2017 version | Hillaire |
| --- | --- | --- |
| Idea | All scattering is computed ahead for every height, view and sun: a table with 4 dimensions, 256×128×32 texels | Two small tables that do not depend on the view, and two that are drawn again for the camera |
| Error against a path tracer by day, red, green, blue | 1.4, 2.3, 6.1 · 10⁻³ | 0.9, 1.7, 5.1 · 10⁻³ |
| Sunset | Good. With the usual compact table the orange of the haze is wrong | Good. Scattering after the second is taken as equal in all directions, so thick haze is less exact |
| From the ground to 15 km | Yes | Yes |
| Haze over 100 km | The difference of two values of the table. Hillaire reports errors at the horizon | A table for the camera. Hillaire stops at 32 km, so ours has other distances |
| Cost per frame | 0.22 ms at 1280×720 on a GTX 1080 | 0.31 ms with all tables |
| Cost when the haze or another property of the air changes | 250 ms for the tables; the sun is one of their dimensions and may move freely | Nothing extra, the tables are drawn again anyway |
| Sunlight at every height, for the cloud | A small table | The same table |
| Light from above and below, for the cloud | From above: a table for every height. From below: none | None, but its table of multiple scattering makes both cheap |
| WebGL 2 without compute shaders | Yes, Bruneton has a demo. Needs drawing into 3D textures | Yes. Hillaire's code has a compute shader for one table, but a fragment shader can do it too |

Not compared in detail: the fitted models of Preetham and of Hosek and Wilkie, because they work only from the ground and have no haze, and simple ray marching for every pixel, because it costs more and leaves out multiple scattering.

**Choice: Hillaire.** It is as exact as the other one, the tables are small enough for the GPU of a laptop, and the haze of the air can later follow the moisture of the day. No code was copied. What we do differently:

- **On the CPU** (`src/render/sky-model.ts`): the tables that never change, for the sunlight and the multiple scattering, and a third one that is ours, for the light from above and from below at every height. This takes about 0.1 s when the page opens. In return the lights and the exposure are known without asking the GPU, and the model runs in tests.
- **On the GPU** (`src/render/sky-nodes.ts`): the table of the sky, 128×128, and the table of the haze, 32 distances up to 200 km with 32×48 directions each. The directions are relative to the sun and the horizon, not to the picture, so turning the camera changes nothing. Both are drawn only when the height of the camera changes by 0.2% or the sun moves. The haze keeps red, green and blue of the transmittance; the paper has only their mean, and over 100 km that would be wrong for a white cloud.
- **Colors.** The red and green coefficients of the literature belong to 680 and 550 nm, and red in sRGB is seen closer to 600 nm. Ours were fitted to the same model at 15 wavelengths from 400 to 680 nm, with the spectrum of the sun, the ozone and the eye from Bruneton's code. The comparison has 28 points of the sky and 5 of the sunlight, with the sun from 70° to -3°; the sunlight counts twice. The root mean square of the logarithmic error fell from 0.31 to 0.02 for red and from 0.05 to 0.01 for green. Blue kept its value: for the sky it is within about 9%, but the light of a sun lower than 5° is less exact.

**The sun.** `sunPosition` in `src/atmosphere/sun.ts` has the formulas of Meeus, as the [solar calculator of NOAA](https://gml.noaa.gov/grad/solcalc/) does. The time is an argument. Place: 38.5° N, 98.5° W. Start: May 21, 2016, 18:30 [TUNE].

| Check | Limit, set before | Result |
| --- | --- | --- |
| Distance from the position of the [US Naval Observatory](https://aa.usno.navy.mil/data/celnav), 12 moments from 2007 to 2026 | 0.02° | Within the limit |
| Refraction, 11 moments with the sun at 2° or higher | 0.02° | Within the limit |
| Sunrise, noon and sunset, 5 days, two of them with a change of the clock | 1 minute | Within the limit |
| Table of the sky against a sum of 1000 steps on the CPU, 4 times of day, 3 heights, 50 directions | 5% | 1.6% |
| Light of the haze, up to 100 km | 5% | 2.2% |
| Transmittance of the haze | 0.02 | 0.004 |
| Sunlight, light from above and below | 2% | 0.1% |

The last four are the same on WebGPU and WebGL 2. They check the tables, not the model: both sides have the same multiple scattering.

**The night sky, first part, 2026-12-28.** Moon, planets and stars are calculated, and nothing of them is drawn yet. The code is in `src/atmosphere/moon.ts`, `planets.ts`, `stars.ts` and `star-table.ts`, the values are in `src/config/night-sky.ts`. The time is an argument here too, and every body has azimuth, height and height with refraction as the sun has. Rules, table and reference values come from the astronomer.

| What | How | Holds for |
| --- | --- | --- |
| Moon, `moonPosition` | Meeus, chapter 47: the largest 24, 13 and 24 terms for longitude, latitude and distance. Then the parallax: `tan h' = (r sin h - R) / (r cos h)` with the height `h` and the distance `r` from the center of the Earth and its radius `R`. Without it the moon stands up to 1° too high | Every date from 2000 to 2050 |
| Its phase and brightness | Phase angle `i` from the angle to the sun, Meeus, equation 48.3; lit share `(1 + cos i) / 2`; `V = 0.21 + 5 log10(r Δ) + 0.026 i + 4e-9 i⁴` (C. W. Allen, known from memory; distances in astronomical units, `r` of the sun taken as 1), and 0.12 darker near the full moon, as Horizons says | The same |
| Mars, Jupiter, Saturn, `planetPositions` | Lines through the places of [NASA/JPL Horizons](https://ssd.jpl.nasa.gov/) as seen from Kansas, by the astronomer | 48 hours before and after midnight of 21 to 22 May 2016. On other dates there are none |
| Stars, `starPositions` | 240 stars from Wikidata, precession IAU 1976 (Meeus, equations 21.3 and 21.4), sidereal time (12.4), horizon (13.5 and 13.6) | Places: every date. But only stars of an evening in May are in the table, so on other dates a part of the sky has none, for example most of Orion |

**With another `date=`** the moon is right in place, phase and brightness, the planets are missing except from 20 to 23 May 2016, and the stars stand where they belong, but not all are there.

**Which stars are seen** [TUNE], `brighterThanFaintest`. The planets follow the same rule. A star above the horizon is seen if

`V + k X(h) ≤ L + k - 0.04 max(0, 12 + s)² - 1.9 max(0, 1 - ρ / 15)`

with `k` = 0.25 magnitudes, the air mass `X` of Kasten and Young (1989), the height `h` without refraction, the limit straight up `L`, the height of the sun `s` in degrees and the angle to the moon `ρ` in degrees; the last part is 0 while the moon is below the horizon. The dusk was fitted by the astronomer to B. Schaefer's program VISLIMIT.BAS (Sky & Telescope, May 1998), the part of the moon to its accepted glow. `L` is 3.5; the author chooses between 3.5 and 3.0 in the game. The function gives the distance to the limit in magnitudes, so that the drawing can fade stars in and out.

| Stars seen, clear sky | 21:00 | 21:15 | 21:30 | 21:45 | 22:00 | 22:30 | 24:00 | 02:00 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `L` = 3.5 | 2 | 14 | 36 | 68 | 72 | 74 | 78 | 78 |
| `L` = 3.0 | 1 | 7 | 24 | 35 | 39 | 41 | 40 | 44 |

| Check, `tests/night-sky.test.ts` | Limit, set before by the astronomer | Largest difference |
| --- | --- | --- |
| Moon, planets and sun of the night against Horizons, 7 moments, and the moon every hour from 20:00 to 04:00 | 0.1° | 0.02° |
| 8 stars against the US Naval Observatory | 0.1° | 0.011° |
| Angle between moon and Mars at 23:00 | 0.1° | 0.01° |
| Rise of Saturn at 21:32 | 1 minute | Within the limit |
| Brightness of the planets / of the moon at 22:00 | 0.05 / 0.15 | 0 / 0.05 |
| Number of stars at 22:30, `L` 3.5 and 3.0 | 3 | 0 |

The moon was also compared with Horizons at 93 other moments, 49 from 2000 to 2049 and 44 in May and June 2016: the largest difference is 0.021°, and 0.13 magnitudes, near the full moon, where 0.12 are intended. Seven of them are in the tests.

**Units.** Light falling on a surface is in kilolux, light seen by the camera in kilocandelas per m². A white matte surface with E klx sends out E / π kcd/m². The unit is not the lux, because the 16-bit numbers of the picture end at 65504. The same exposure and tone mapping (`src/render/tone-mapping.ts`, AgX and a grading after it) apply to everything. The exposure follows the light of a clear day on the ground (`exposure` in `src/config/sky.ts`) and, in part, the light that the cloud leaves around the camera, see 2.4. It never follows the picture, so the base of a storm stays dark. What the tone mapping does to colors is in 2.4c.

**For other tasks:** `view.sky`, the class `Sky` in `src/render/sky.ts`. All of these return nodes and only read small tables, so they can be used in every material, in the vertex stage, and in a loop.

| Member | Gives |
| --- | --- |
| `toSun` | Unit vector to the sun, scene axes |
| `sunlight(height)` | Sunlight on a surface facing the sun, klx, also after sunset on the ground |
| `ambient(height)` | `above`: light of the sky on a level surface; `below`: light of the ground and the air under it, klx. Divided by π it is the mean radiance of that half of the sphere |
| `irradiance(normal, height, sunShare?, skyShare?)` | All the light on a surface, klx. The shares, 0 to 1, are what the clouds leave |
| `hazeTo(position)`, `hazeAlong(direction, distance)` | `light` that the air in between adds, kcd/m², and its `transmittance`: `color * transmittance + light` |
| `radiance(direction)` | The clear sky without the disc of the sun, kcd/m² |
| `light(material, normal)` | Makes an unlit material matte and lit: its `colorNode` becomes the reflectance |
| `lights` | A directional and a hemisphere light with the same values, for the lit materials of three.js. They are in the scene |
| `daylight` | Light of the clear day on level ground, klx, and the part of it that comes straight from the sun |
| `exposure` | That of a clear day. The view multiplies it by the opening under the cloud |
| `setTime(time)` | Moves the sun, the lights and the exposure |
| `setHaze(haze)` | Changes to the air of another day, about 0.1 s |

**Haze of the day, task 2.31** [TUNE]. Before this every day had a visual range of 100 km and a deep blue sky. The author looked at his research of the sky around tornadoes and agreed on three days on 2026-12-26, with blue sky left high up and far from the storm.

| Day | Moisture | Visual range at the ground | Scale height | Asymmetry | Absorbed share |
| --- | --- | --- | --- | --- | --- |
| Clear | 12.5 g/kg | 100 km | 2000 m | 0.8 | 10% |
| Usual | 14 g/kg | 40 km | 1300 m | 0.65 | 2.5% |
| Thick | 15.5 g/kg | 20 km | 1100 m | 0.65 | 2.5% |

- `hazeOfDay(qv0)` goes evenly between them. `?haze=clear`, `usual` or `thick` puts in the air of another day for pictures.
- The hazy air is low, so the horizon gets white while the zenith stays blue. With the asymmetry and the absorption of the clear day it was gray away from the sun.
- `moistureOf(seed)` in `src/game/run.ts` draws the moisture of a run from 12.5 to 15.5 g/kg in steps of 0.5, 14 most often. So a hazy day is also one with lower clouds and more tornadoes. With 400 seeds on the moderate hodograph, a tornado within 30 minutes: 14% of the runs at 12.5 g/kg, 25% at 14, 31% at 15.5, and 24% of all, before 25%.
- The tables of the thick day differ from the sum of 1000 steps by 3.7% for the sky, 3.8% for the light of the haze and 0.014 for its transmittance, within the limits above.
- In the shadow of the storm the wheat is olive on hazy days instead of green, because the light of the sky is whiter there.

The haze is `scene.fogNode`, so every material has it unless its `fog` is off. A material that puts the haze in by itself, like the cloud, has to turn it off.

**Measured** on an Apple M4 Max in headless Chromium at 1920×1080, while other programs were running: 8 s of the benchmark flight, median of the GPU time.

| | WebGPU | WebGL 2 |
| --- | --- | --- |
| The two tables, pass `sky` | 0.32 ms | 0.36 ms |
| Pass `scene` before this task | 0.51 ms | 1.36 ms |
| Pass `scene` with the sky, the haze and the light | 0.87 ms | 1.61 ms |

The GPU lowers its clock when it has little to do. Drawn 40 times in a row, the tables took 0.13 and 0.31 ms. Not measured: the RTX 3060 and other Macs.

### 2.5 Ground and grass, first part

**Comparison of the methods.** The descriptions come from summaries and not from the full texts, so check them there before relying on a detail.

| | Idea | Why not taken as it is |
| --- | --- | --- |
| [Ghost of Tsushima](https://gdcvault.com/play/1027214), GDC 2021 | Every blade is a curve. A compute shader places the blades of each tile, drops the invisible ones, and reads the wind from a texture | Needs compute shaders and indirect drawing, which WebGL 2 lacks |
| [GPU Gems, chapter 7](https://developer.nvidia.com/gpugems/gpugems/part-i-natural-effects/chapter-7-rendering-countless-blades-waving-grass) | Crossed quads with a picture of many blades, moved at their upper edge | Needs textures and transparency, and the quads show from above and in strong wind |
| [GPU Gems 3, chapter 16](https://developer.nvidia.com/gpugems/gpugems3/part-iii-rendering/chapter-16-vegetation-procedural-animation-and-shading-crysis) | Bends whole plants and then corrects their length | Good for bushes; for a strong bend the shape is only corrected, not right |
| [Jahrmann and Wimmer, 2017](https://www.cg.tuwien.ac.at/research/publications/2017/JAHRMANN-2017-RRTG/) | Blades as curves with forces, culled one by one | Compute shaders, and the state of every blade has to be stored |

**Choice:** blades made of triangles as in Ghost of Tsushima, but placed in the vertex shader. The CPU picks the square tiles of 16×16 blades that may be visible, and each blade gets its place, height and color from a hash of its cell in the world. So nothing is stored, a blade is always the same, and WebGPU and WebGL 2 run the same code. The price is that blades that have ended still pass through the vertex shader.

- **Three sets of blades** lie over one another and end at 18, 50 and 120 m, the denser the closer. Every blade ends at its own distance and shrinks before it. From 1 to 20 m the blades lose their own shade and lean until they have the color of the ground, which is drawn as a stand of plants everywhere.
- **Softer near the camera, task 2.30** [TUNE]. Every blade had its own brightness, dark gaps between them, and looked too sharp under the soft storm. Now blades differ half as much or less in brightness and turn, their feet are less dark, the ears less bright, and they are wider and a little fewer. The waves keep their light and dark, which gives the field its volume. The author chose this on 2026-12-26 from two versions; the softer one was flat on green fields. At the edge of a wave some dark stalks still stand before the light crest: weaker waves on the blades hardly helped and made the field flatter. The frame takes as long as before on the M4 Max, still views in a browser without a screen: 5.66 and 5.57 ms near the tornado, 6.27 and 6.14 ms at dusk.
- **No flicker far away, task 2.35.** The author saw a trembling band of light and dark dots below the horizon. The picture of the cloud, which takes away the light that the air in the shadow of the storm does not send, lies just before the ground. The tips of far blades stood before it and their feet behind it, and both had only the air as far as the blade. So neighbors were brighter or darker than the field, and since the haze of 2.31 much more so. Now far blades have the air and the depth of the ground behind them, at the same place in the picture. The third set also ends at 120 m instead of 220, a wish of the author for less detail there. In that band the green channel changed by 7 to 10 of 255 from one picture to the next while the storm ran, and now by 0.6 to 0.8 (tornado wrapped in rain, 18:50, Retina, two strips of 11 rows of pixels).
- **Ground** (`ground-map.ts`, `ground-surface.ts`): a map of 512×512 cells of 402 m, made from a seed, with six crops, sections of one mile, and circles of pivot irrigation. The map repeats after 206 km. Patches, strips, rows and tracks come from noise and fade out before they are smaller than a pixel. The land has its own seed, not that of the run.
- **Bend** (`grass-bend.ts`): the load is `(speed / bendSpeed)²`, and the bend is `load / (1 + load)` of the largest angle. A blade is an arc, whose length is exact for every angle, so it cannot stretch. The largest angle is 1.5 rad at the tip, just above the horizontal.
- **Wind** (`field-wind.ts`): `WindMap` computes `StormNodes.windAt` 1 m above the ground once per frame, on three nested grids of 256×256 cells of 4, 16 and 64 m. The blades and the ground read it from there. Any function of the type `WindFunction` can take the place of `windAt`.
- **Light** (`field-light.ts`): `sky.irradiance` on a level surface, times the albedo, over π. Leaning blades mirror a part of the sky and the sun, and that is what makes the gusts visible. **The shadow of the cloud** comes from `shares` in `createFieldLight`, `Cloud.shares` of 2.4: a function from the offset from the camera to what is left of the sun and of the sky.
- **Precision:** shaders never see a large coordinate. The CPU splits the place of the camera with 64 bits into whole cells and a rest (`anchor.ts`), and everything is drawn relative to the camera. So these materials have their `fog` off and add the haze by themselves.
- **Settings** for task 2.8: `grass.density` and `grass.distance` in `src/config/field.ts`.

**Passes.** A GPU can only be timed between render passes, and each pass has to store and load the whole picture. So `SceneDrawer` in `passes.ts` draws `scene` (the sky), `grass and crops` (with the wind map), `ground and roads` and `post-processing` one by one only while somebody listens to the timer: in the benchmark and while the tab Dev of the settings is open. Otherwise everything is one pass. The grass comes first, because it hides much of the ground.

**The storm on the page.** `view.show(moment)` puts a moment into the shaders. The player plays the storm, stops it and jumps, see 2.42. A change of the weather begins a new run at the same second, another seed at the strongest moment of its first tornado. The benchmark does not use the worker: `recordFlightStorm` calculates 30 s near the strongest tornado of a fixed run before the flight, in about 0.2 s, and the moment depends only on the share of the flight.

| Check | Limit, set before | Result |
| --- | --- | --- |
| Length of a blade, 0 to 150 m/s | 10⁻⁵ of it | Within the limit |
| Blade on the GPU against the CPU | 0.1 mm for 1 m | Within the limit |
| Movement of a blade in the world when the camera creeps by 0.3 mm, 43 km from the origin | 0.05 mm | Within the limit |
| Wind from the map against `windAt` on the CPU, before the first moment and over two runs | 0.05 m/s + 1% | Within the limit |

All four pass on WebGPU and WebGL 2 with SwiftShader; the first is a test of the formula on the CPU.

**Measured** on an Apple M4 Max in headless Chromium, WebGPU, 1920×1080, with the storm of the benchmark, median of the GPU time. Each number is the difference between the whole frame with and without the part, with the frame rate not limited, so that the GPU runs at its full clock:

| | Cost |
| --- | --- |
| Whole frame in one pass, flight | 0.6 to 0.7 ms |
| Ground, from 3 km, where it fills most of the picture | 0.5 ms |
| Grass, from 1.7 m, with 200,000 blades | 0.25 ms |
| Wind map, calculated 500 times in a row, storm with a tornado | 0.03 ms |
| The same with the even wind | 0.03 ms |

**The times of the single passes are higher and overlap.** Apple GPUs begin a pass before the one before it has ended, so a pass also contains waiting: `post-processing`, one simple copy, shows as much as the ground before it. At 60 frames per second, where the GPU also lowers its clock, the flight gives 1.8 ms for `grass and crops` with the storm and 2.4 ms with the even wind (the difference is noise), and 1.9 ms for `ground and roads`; the whole frame in one pass takes 2.7 ms. So by these numbers the grass misses its goal of 1.5 ms, and by the difference it is far below. WebGL 2 at 60 frames per second: 3.0 and 4.1 ms, and 3.7 ms for the whole frame. Not measured: the RTX 3060 and other Macs.

### 2.3 Shape of the cloud

**Where the code is.** `src/storm/cloud.ts` and `src/storm/cloud-noise.ts`, values in `src/config/cloud.ts`. Everything is computed from `StormState` and the day, without memory, so any moment can be drawn directly.

```ts
const field = createCloudField(sounding, indices, precipitation, seed);  // once per run, about 0.3 s
const frame = cloudFrame(field, state);                                  // once per step
cloudAt(frame, [east, north, z])                                         // 0..1, how much cloud
cloudShapeAt(frame, east, north, z, out)                                 // the large shape alone, `cloudShape` names the places
cloudDistanceAt(frame, east, north, z, climb)                            // m that a ray can skip, 0 or less near the cloud
cloudBox(frame)                                                          // { from, to }, no cloud outside
```

- `precipitation` is the `PrecipitationField` of the run, which the storm in the worker has and the page does not. `createCloudField` would block the page, so it belongs in the worker too. A `CloudField` has only numbers, arrays and one `Uint8Array`, so it can be sent. `createStormRun` makes it with the run.
- **Two steps:** the large shape is a distance in m, negative inside. Noise moves the surface by at most `lumps`, and from there the density grows over `edge`. Beyond `lumps` no noise is read. In a box of 80×80×13 km around the storm that is 85% of the places.
- **Bound:** `cloudDistanceAt` is a distance, not only a yes or no. It leaves a layer of up to 800 m around the cloud, 75 m under the base and up to about 230 m around the wall cloud and the tail cloud. It is divided by `field.steepness`, 1.36 to 1.6, because leaning and sloping surfaces make the distance too large. Below the base there are only the lowerings, so there a ray that rises by `climb` m for every m can go to the base or to the lowerings, whichever is nearer. Without `climb` the distance holds in all directions.
- **Noise as a texture:** `field.noise.data` is a cube of 64³ texels with 2 channels of 8 bits, 512 KB: RG8, linear filter, repeat. Texel `i` belongs to the coordinate (i + 0.5) / 64. Red has round heads for the tower, green is smooth for ice and rain cloud. A place needs two reads, large (12.8 km per tile) and small (2.9 km), at the underside a third (1.1 km), and more where the looks of parts blend. The large read gives both channels: the smooth one says how wild the cloud is there. On the GPU the texture is RGBA8, 1 MB: blue and alpha have the slope of the round heads along `x` and `y`. The angles, `rise` and `drift` are for the CPU to reduce to one tile before they become 32-bit numbers.

**Parts.** Sizes marked TUNE were chosen by looking at pictures.

| Part | Rule | Published |
| --- | --- | --- |
| Tower | Radius 1.8 `mesoR`, its middle 0.4 `mesoR` ahead of the mesocyclone. Grows in `tower` by the rule `p (2 - p)` of the progress. Leans by half the mean wind relative to the storm, divided by √(2 CAPE), at most 0.5 | The mesocyclone has a diameter of 3 to 10 km [1] and lies at the edge between updraft and RFD [2]. A strong updraft is almost upright, a weak one leans [3] |
| Dome | 0.3 √(2 CAPE) / 0.02 s⁻¹ above the EL, at most 2 km | Up to 2 km [4] |
| Base | Flat, at the LCL. No rain cloud under the tower | Dark, flat and without rain under the updraft [1] |
| Wall cloud | Under the mesocyclone, down to 0.55 LCL. Radius 0.45 `mesoR` at the bottom, but at least 2.1 `rm` of the tornado, wider upward by 0.7 m for every m, at most 320 m. Around a tornado with an `rm` from 210 to 400 m it loses its tilt and its large lumps. Lowers with the progress of `organizing`, rises with that of `decay` | A fraction of a mile to almost 5 miles across [5] |
| Tail cloud | From the rim of the wall cloud toward the heaviest rain, 1.9 `mesoR` long, bent by 0.3 of its length to the right, thinner outward. Sizes are shares of the depth of the wall cloud under the base, at most 330 m of it: half as wide as 1.2, half as high as 0.6, its middle 0.35 above the bottom of the wall cloud and 0.1 at the tip. Its root is a wedge up into the base, over 0.65 of its length. Every storm differs from these values, see task 2.25. Comes and goes with the wall cloud | Its base is about as high as that of the wall cloud ([glossary](https://forecast.weather.gov/glossary.php?word=tail+cloud) of the weather service). Seen in the photos named below. No source for the sizes |
| Clear slot | An arc 0.95 `mesoR` from the center, 0.8 `mesoR` wide. It begins 35° to the right of the rear and reaches 95° to the other side with `rfd` = 1, 3 km deep. Its angle, depth and width grow with `rfd` | A horseshoe-shaped gap in the base [6], a narrow deep slot that wraps around the place of the tornado [7], on the west or southwest side of the wall cloud [8] |
| Cloud over the rain | A cone that opens upward, drawn out along the rain. Place, direction and size are fitted to five rain maps of the day, for `mesoV` of 2.5 to 30 m/s. Its underside is lowest over the heaviest rain and rises away from it | Echo at middle heights hangs over 6 to 25 km [3]. No clear base in the rain [1] |
| Anvil | Top at the EL, 2.5 km thick or 0.3 of the height of the storm. Its middle moves away with the wind at the EL relative to the storm, up to 70 km long | 100 km across and 300 km long [1]. No source for the thickness |
| Flanking line | 4 smaller towers, 9 km long, between the rear and the right of the inflow. A new one every 8 minutes, and the nearest one goes into the main tower | Small cumulus far out, taller ones close to the updraft, into which they are drawn [1]. On the southwest side [8] |
| End | In the last `decay` the base rises and breaks up while `mesoV` goes from 10 m/s to 0. A thin anvil stays | The echo top sinks by 2 to 7 km [3] |
| New cycle | `mesoV` stays at 10 m/s, so tower and rain stay. The wall cloud and the slot go and come again. Everything moves with `pos` | |
| No LFC | One cumulus 700 m high, which dissolves in `decay` | |

[1] Stull, [Practical Meteorology, chapter 14](https://www.eoas.ubc.ca/books/Practical_Meteorology/prmet102/Ch14-Tstorms-v102.pdf). [2] Lemon and Doswell (1979), Monthly Weather Review 107, 1184–1197; only the abstract was read. [3] [Lemon (1977)](https://repository.library.noaa.gov/view/noaa/6443/noaa_6443_DS1.pdf), NOAA Technical Memorandum. [4] [Bedka et al. (2010)](https://www.ssec.wisc.edu/~jasono/papers/bedka_jamc_feb2010.pdf), known only from a search summary. [5] [Glossary](https://forecast.weather.gov/glossary.php?word=wall+cloud) of the weather service. [6] [Spotter guide](https://www.weather.gov/spotterguide/supercell2) of the weather service. [7] [Davies-Jones](https://ams.confex.com/ams/pdfpapers/104563.pdf), National Severe Storms Laboratory. [8] [Storm Spotter's Dictionary](https://www.weather.gov/media/fwd/skywarn/StormSpottersDictionary.pdf), weather service in Fort Worth.

**Joint with the funnel (task 2.6).** `frame.wall` is the wall cloud: its middle, bottom and radius at the bottom. `funnelRadius` is infinite at the base, so the funnel is limited by this radius. In the rope stage the top of the tornado goes toward the edge of the wall cloud, since task 1.4a not beyond it. There `frame.collar` is a small lowering of its own around `pos + topOffset`, with a radius of 3 `rm`, at least 250 m. Its depth grows with `vm` up to 20 m/s, so it appears and goes without a jump.

**The detail after photos.** The author asked for a cloud that billows a little more. It was compared by eye with photos on Wikimedia Commons, which are only looked at and not part of the game: [Chaparral Supercell 2](https://commons.wikimedia.org/wiki/File:Chaparral_Supercell_2.JPG), [Overshooting Top](https://commons.wikimedia.org/wiki/File:Overshooting_Top.jpg), [Front Range LP Supercell](https://commons.wikimedia.org/wiki/File:Front_Range_LP_Supercell.jpg) and [Kansas Supercell](https://commons.wikimedia.org/wiki/File:Kansas_Supercell_%2845290454%29.jpeg). [Skeletal classic supercell](https://commons.wikimedia.org/wiki/File:Skeletal_classic_supercell.JPG) is known from a description only.

- The upwind side of the anvil has large round heads with smaller ones on them, like the tower, instead of streaks that ended in spikes. Its upper face and everything downwind stay streaked. `heads` in `cloudShapeAt` says where.
- The small heads of the tower have a share of 0.34 instead of 0.3, and its edge is 150 m instead of 200 m wide. In the picture of the tower against the sun this can hardly be seen. More was tried: a share of 0.42 gave grains of one size everywhere. Since task 2.3a the share is 0.27 to 0.32 and the width of the edge varies, see there.
- The amplitudes in m are the same as before, and so is the bound.
- The shaded cloud over the rain was left smooth away from that side, as in the photos.
- Still different: the heads in the photos are more uneven in size, and a few small pieces of cloud float in front of the rim. The bands and ragged layers around the base of the Kansas storm are missing.

**Joint of the tower and the cloud over the rain.** `spread` in `cloudShapeAt` says where the detail of the tower gives way to streaks. It began 1.5 km before the surface of the rain cloud, so the side of the tower next to it lost its heads and ended in a straight edge. Now it begins at that surface: the tower keeps its heads until it is inside the rain cloud, and they fade out along the next 1.5 km of the rain cloud. The distance to the surface is the same as before, and so is the change toward the anvil, except where the rain cloud is nearer than the anvil.

**Relief of the underside, task 2.6b.** The author found the clouds above the tornado too flat. The base and the wall cloud had lumps of 40 m, the smallest of them 180 m wide. The values here are those since task 2.3a.

- **Base:** the lumps move it by up to 75 m. They have three sizes, about 1600 and 800 m, 360 and 180 m, 140 and 70 m, with shares of 0.12, 0.56 and 0.26. The last two are bands, see below.
- **Wall cloud:** its radius changes along the rim by 16% once and 10% twice around it, and its bottom is tilted by up to 100 m at the rim. From 0.4 to 0.8 of its radius the lumps grow to 130 m, at most 0.6 of its depth, so the lower edge is torn and pieces come off it. The middle keeps the lumps of the base, because the check of 0.7 LCL allows no more. `wallLumps`, `wallTilt` and `wallSide` of the frame say this.
- **Edge:** at the base the density grows over 0.75 of the way that it needs at the tower.
- **Only in the picture:** a fourth size of 40 and 20 m, cut inward by up to 0.3 of the lumps, so the bound holds. It fades out from 3.5 to 9 km, the third size from 14 to 30 km. `densityAt` and `cloudAt` do not have it.

**Uneven billows, bands, tail and edges, task 2.3a.** Agreed with the author on 2026-12-25. Compared by eye with [Chaparral Supercell 2](https://commons.wikimedia.org/wiki/File:Chaparral_Supercell_2.JPG), [Kansas Supercell](https://commons.wikimedia.org/wiki/File:Kansas_Supercell_%2845290454%29.jpeg), [Wall cloud with tail cloud](https://commons.wikimedia.org/wiki/File:Wallcloudwithtailcloud.jpg), [Wall cloud with lightning](https://commons.wikimedia.org/wiki/File:Wall_cloud_with_lightning_-_NOAA.jpg), [Needmore](https://commons.wikimedia.org/wiki/File:Supercell_thunderstorm_over_Needmore,_Texas._May_4,_2019.jpg) and [Seymour](https://commons.wikimedia.org/wiki/File:Seymour_Tx_Supercell_05-18-2017_2336Z.jpg).

- **Noise:** the heads are parabolas around random points, `size - distance²`, and the highest one counts. Each point has its own size, so large heads swallow small ones and the creases stay sharp. In regions of a quarter of the cube the relief goes from 0.45 to 1 of its strength, and the share of the smaller heads from 0.22 to 0.6. The funnel reads the same noise, and with fewer small heads its finest detail falls below the limit of its test.
- **Calm and wild:** `wildness`, 0 to 1, comes from the smooth noise of the large read. It raises the share of the small lumps of the tower from 0.27 to 0.32, and the large lumps push the small ones aside by up to 160 m.
- **Bands of the base:** the noise of the small and the smallest lumps is wound around the middle, 2 and 6 tiles for a full circle, and goes up by one tile on that way, so there is no seam and no two sides are alike. The bands move inward at 5 m/s, and the large lumps bend them. They begin between 150 and 900 m from the middle. A sine of the sum makes flat steps of them.
- **Plates:** from the base up to 3.8 km above it, layers 560 m apart wind around the tower, steep below and sloping back above. They replace 0.25 to 0.5 of the heads, more where the cloud is calm. `frame.plates` is their strength, 0 to 1. It grows with `mesoV` from 8 to 24 m/s and with the storm-relative helicity of the day from 50 to 350 m²/s².
- **Edges:** the density of the tower grows over 1.6 times `edge` where the cloud is calm and 0.85 times where it is wild. The base has 0.6 of that wildness. The edge of the anvil is 700 m wide, and its streaks are 4.5 times as long as wide.
- **Beside the clear slot:** low down, where the tower behind the slot is thin, its lumps are weaker by up to 0.85, within 900 m of the slot and 1.5 km above the base. Without this the sky showed through a hole in the cloud beside the wall cloud.
- **In shaders:** `surfaceAt` changes `edge` of the shape, so `densityFrom` has to come after it.
- **Cost on the GPU,** one rough run on the M4 Max with other work on it, WebGPU, 1080p, the same version twice differs by up to 1 ms: 1.1 to 2.3 ms more a frame within 6 km of the storm, 0.8 ms at 15 km, none in the core of the rain. The share of each part is not known; it is to be found in the work on speed.
- **Still different from the photos:** the tail is even and has few scraps, it can hardly be seen from the southeast at 6 km, there is no loose scud, and the plates are less sharp than in the Kansas storm.

**Shape after the tornado research.** Agreed with the author on 2026-12-25 after drafts beside photos. In the first draft the tiers and grooves stood out like the layers of a cake, so he chose a softer one: the relief and its light are weaker, the shape is the same. These values replace those above where they differ [TUNE].

- **Wall cloud:** down to 0.55 LCL, see section 5. Its radius changes along the rim by 20% once and 13% twice around it, the lumps of the rim grow to 210 m, at most 0.55 of its depth, and it widens upward by 0.7 m for every m, at most 320 m, so that a deep one does not fill the clear slot. The scraps of the finest size are fewer and softer.
- **Tiers,** `tiers`: up to 1.4 radii of the wall cloud from its middle, ending at 2.15, the base hangs down in rings 520 m apart that wind like one spiral. Each has a torn lip and a dark hollow behind it. They get larger lumps than the base, `tierLumps` of the frame. They begin between 100 and 450 m from the middle, because closer in they would be spokes.
- **The rest of the base** is calm: the bands keep 0.7 of their strength there.
- **Grooves,** `plates`, in place of the layers like plates: six smooth bands wind up around the lower tower like the threads of a screw, 1700 m from one to the next, up to between 2.2 and 6 km above the base. They need a helicity of 0 to 200 m²/s² instead of 50 to 350. Under the outer base they sweep on toward the middle, but end 4 to 3 km from it. Closer in they were a fan of rays from one point for somebody near the wall cloud, who looks along them.
- **Tail:** its lumps are 0.8 of those of the rim (0.65 since task 2.26), so it is torn, and it gets thinner to nothing.
- **Anvil:** smooth. Round heads are left only on its sides, up to 2 to 15 km from the tower. The dome over the tower is as before; from the ground the edge of the anvil hides it.
- **Light:** the light from the horizon is 1.45 times as strong on lips and 0.62 times in hollows (`lowSun.lips`). Between the tiers and the grooves, and on grooves seen at a flat angle, a tenth of this difference is left. Thin far rims of the anvil and the base toward the sun keep 0.15 of their sunlight for an eye under the storm (`farRims`): they were bright scratches.
- **Vapor** covers only what cloud and rain leave of the open sky. Before, it lay on cloud farther back and made pale patches with hard edges. A thin near edge of cloud has a distance of its own if 1000 m of clear air or more lie behind it, so that the rain between them is drawn.
- **Still different from the photos:** with the sun behind the viewer the tiers are soft and the open sky is behind the funnel instead of dark rain; the grooves are weak from 6 km; faint streaks and a faint edge are left where the fan and the scratches were.

**Tail cloud without beads, task 2.21.** Its end was a row of beads, and where it began two balls hung beside the wall cloud. There were three causes, each found by switching it off:

- **Too large lumps.** They moved the surface by up to 183 m everywhere, but the tail gets thinner to nothing. Without lumps the tail was one piece. Now they are at most 0.7 of half of its height there and 20 m, so only the last part may be torn into scraps.
- **Bands across it.** The noise of the base is wound around the wall cloud, so its bands crossed the tail one after the other, 200 to 350 m apart. The tail now has a pattern of its own in two sizes, three times as long as wide, that moves toward the wall cloud at 10 m/s, `tailCloud.detail`. The sixth value of `cloudShapeAt`, `tail`, says where it takes the place of the other one, over 200 m [TUNE].
- **A round end at the rim.** The rim of the wall cloud is lopsided, so where it is narrow the end of the tail stood beside it as a ball. Now the tail goes on into the wall cloud by 0.7 of its radius and rises there by 0.35 m for every m. Its underside also hung 130 m lower than the wall cloud; now it is 80 m.

**The funnel behind the rim, task 2.21.** For rays that go up the tornado was always drawn before the cloud, so its wide top, about 700 m behind the near rim of the wall cloud, was a flat disc painted over it. Now the cloud hides it where it is 60 to 250 m nearer [TUNE], `cloudDrawing.beforeVortex`.

**Weaker fan in the base, task 2.21.** Seen from under the base near the wall cloud, dark and light streaks spread from one point beside it. With tiers, scraps, bands and grooves all switched off nearly all of them were gone, and tiers, scraps and bands each brought back a part, so the cause was in what they share: `cloudDetail.spiral` turned the middle of the noise by 2.6 radians against the surroundings. This shears the noise, by 1.1 to 1.3 at 1.5 to 3 km, and makes round lumps about three times as long as wide. With 0 the steep rays were gone. Shorter bands, bands that wind inward and tiers that end nearer to the wall cloud did not remove them. Now it is 0.75 [TUNE], which makes lumps at most 1.5 times as long as wide. A few low lines beside the wall cloud still run together. The lumps and bands of the base lie elsewhere than before.

The test of the lumps looked at one moment, which is a single sample of the noise: at 3000 s those of 100 to 400 m were 2.9 m high on one side with 0.75, with a limit of 4 m, and with 2.6 they were below it at other moments. Now it takes the median of 24 moments on both sides, with the same limits. The author agreed to the new pattern and to this on 2026-12-26.

**Three faults of the shape, task 2.22** [TUNE]. Seen in the pictures for the acceptance. Each cause was found by switching parts off.

- **Knob in the flanking line.** The youngest towers have a radius of 0.4 to 1 km, but got the lumps of the main tower: up to 800 m high, with heads 1.6 km wide. So the noise blew one of them up to a single smooth ball, and the grooves of the main tower took the place of its small heads. Now they have 0.55 of these lumps, a share of 0.6 of the small heads instead of 0.27 to 0.32, and no grooves (`lumps`, `fineShare` in `flankingLine`). This holds from 0.8 to 1.4 km beside the main tower along the line, up to 2 to 3.5 km above the base. The size of the towers is the same.
- **Corner under the rim of the anvil.** The far end of the cloud over the rain is more than 1 km thick there and stood as a blunt block under the thin rim. The rounding of 1500 m between the tower and the anvil was too short for it. The side of this cloud now goes over into the underside of the anvil over 3400 m (`rainFlare`), only where the anvil is thin, away from the tower, downwind and not at the EL. The rim was a straight, sharp line because its lumps of 140 m are 4 pixels high from 37 km. Within 3.6 km of the rim they are now up to 500 m, but above the EL they end, so the top is as level as before. Both begin over the first 15 km downwind (`farDown`), so toward the wind the outline of the anvil is the same.
- **Slabs of a wide tornado** are in task 2.11 below.

**Cost of task 2.22,** all passes of the cloud alone, 1920×1080, M4 Max, headless Chromium, WebGPU, versions in turn, median of 11 rounds: seed 1 at 1230 s from 3 km 4.41 → 4.63 ms, seed 383 at 1360 s from 3 km 4.41 → 4.57 ms; the median of the differences is 0.19 and 0.16 ms. The old version against itself differed by 0 and 0.06 ms. After that the lumps and the joint of the rim were limited to the downwind side, one product more, which was not measured again.

**Ragged tail cloud, task 2.25** [TUNE]. After task 2.21 it was a long smooth needle that looked the same in every storm. The causes are in the values of that task: its height went evenly down to nothing at one point, its lumps were at most 0.7 of half of that height and 20 m, so its outer part had none, its edge was as wide as that of the base (112 m, more than the tail is high out there), and nothing but the detail came from the seed.

- **Shreds.** It loses 0.4 of its height evenly, and from 0.45 of its length on 1.05 more (`thinner`). So at its end it is less than nothing, and only the lumps are left, which grow from 20 to 190 m there (`scraps`). Its edge narrows to 0.45 of that of the base from 0.25 of its length on.
- **Torn outline.** The small lumps are 106 m wide and 159 m long, before 318 m, and have 0.3 of the share instead of 0.25. The picture has a third size, 42 m wide and 71 m long, within 9 km. The large ones are still three times as long as wide and run along the tail, or the beads would come back.
- **Another one in every storm.** Length, thickness, height, slope and bend differ by up to 30%, 25%, 0.2, 0.3 and 0.2 from the values in the table, drawn from the seed, and the middle hangs or rises and swings to the side (`varies`). Two fifths of this come and go with the time, once in 700 to 1100 s.
- **Checked.** The test against beads keeps its limits. Its worst values are now 77 m and 0.54; before the wedge described below they were 81 m and 0.40, and with seeds 2 to 6 at least 51 m and 0.30. Two tests are new: 79% of the last 0.3 of the length are gaps, and tails of 40 seeds differ and change slowly. Looked at with 15 seeds, one of them at three moments 60 s apart. The new edge first broke the limit for the change of the density at the wall cloud, 0.25 instead of 0.18, so it now begins farther out.
- **A side effect.** The box around the cloud reaches lower where the tail does, and the box sets the cells of the grid of the light. In the picture of seed 383 at 17:30 a warm patch on the left of the wall cloud went away with this. It was wrong: the optical thickness toward the sun is 700 to 900 there. In 180 frames each of two storms the tail stays at least 90 m above the bottom of the box.

**Root of the tail cloud, task 2.25** [TUNE]. Accepted by the author on 2026-12-26 with the other corrections of this task. He saw that the tail looked like a separate thing under the storm. In 12 storms (two days, seeds 1 to 6) it touched the base only over the first 500 m, and farther out there were 100 to 200 m of open air between them, over its whole length. In three photos that he chose its upper side comes down from the base in a slope and the whole of it is a wedge. The [dictionary for spotters](https://www.weather.gov/media/fwd/skywarn/StormSpottersDictionary.pdf) of the weather service says why: the air often rises fast where the tail meets the wall cloud.

- **Wedge.** At the wall cloud the upper half of the tail now reaches 120 m above the base (`root.above`) and comes down evenly to its former height at 0.65 of its length. It is also 0.6 wider there. The lower half is as before. The rounding where it meets the others is 160 m instead of 80 m.
- **Checked.** Open air under the base at 0.1 of the length, strong day, median of 13 moments: 170 m before, 0 now. At 0.45 it is 230 m, so there the tail is still one of its own. A longer and higher wedge (250 m, 0.9) was tried too: the tail was lost in the base and its end was blunt.
- **Cost,** measured as below, 9 rounds, before and now: 5.06 and 5.06 ms near the tornado, 4.78 and 4.80 ms at a wide one, 5.36 and 5.55 ms at dusk, 3.94 and 3.90 ms from the side. The old version a second time differed by up to 0.04 ms.

**Shape of the tail cloud, task 2.26** [TUNE]. Accepted by the author on 2026-12-26. In picture 05 the tail was a finely speckled patch beside the smooth wall cloud, with a loose dark piece beyond its end, and in picture 02 a pointed blade with straight edges. Each cause was found by switching parts off; the scraps, the third size, the edge and the wedge changed neither fault.

- **Speckles.** They were the small lumps, 106 m wide and up to 55 m high: half as wide as the smallest of the wall cloud (212 m) and nearly as high. Now they have a share of 0.12 at the wall cloud, up to 20 m, which grows to 0.35 at the end, so only the thin outer part is torn by them (`detail.small`).
- **The dark piece** was cut off by the large lumps, 637 m long and up to 106 m high, where the tail is hardly higher than that. Without them there was no gap. Now they are 425 m long and up to 81 m high.
- **The blade.** Around a tornado with an `rm` of more than 210 m the wall cloud loses its large lumps, and the tail took its own from there: at most 75 m instead of 183 m. But it is beside the tornado and not around it. Now it always has 0.65 of the lumps that the rim has without a wide tornado, 163 m (`lumps` of the tail in `CloudFrame`).
- **Checked.** No limit of a test was changed. Values of the strong day are in the table below; with seeds 2 to 6 and 383 the tail is at least 71 m and 0.42 up to 0.55 of its length. The test of wide tornadoes now also asks that the tail stays the same. Looked at beside the old version: the ten views of 2.9, and 13 other seeds from two directions, one of them at three moments 60 s apart. Outside of the tail and its surroundings the ten views are the same.
- **Tried and not taken:** small lumps as wide as those of the wall cloud everywhere. The end was blunt and smooth, and a hole of bright sky was in the lower edge of picture 06.
- **Left:** single round hollows can be seen in some storms (seed 3 at 1860 s), and against a bright sky the lower edge is a little smoother than before.
- **Not checked:** the time on the GPU, and the tail in motion by eye. There are no more reads of the noise and no more steps, only one product and one mix for every read of the tail.

**Box under the base, task 2.25** [TUNE]. In the picture of seed 100 at 2600 s a pale patch with straight edges stood left under the base. It was the foot of the third tower of the flanking line, 10 km away and 0.87 km in radius, seen below the nearer base and through the rain: without the line it is gone, and without the rain it is a clear block. Such a tower is an upright cylinder on a flat base, with a corner rounded over 100 m, and its lumps begin only 700 m above the base, so just its lowest part is smooth. Now the side of these towers bends into their base over 1000 m (`foot`) and their lumps are complete 250 m above it (`lumpsFrom`). The main tower is the same.

**Dark spots on the tower, task 2.25** [TUNE]. They had two causes, both in hollows between the lumps, where the visible surface lies deep inside the large shape.

- **The wrong side.** The large shape says where the outside is, and it was asked at the place itself. In front of the clear slot the wall of the tower is thin, so 200 m inside it the other side can be the nearest, and the light was read inside the cloud. Now it is asked 1.5 times as far before the place as this is deep (`hollows.before`), at most the height of the lumps. The spot in the picture of 6 km from the northwest is gone, and so are two larger dark patches with hard edges, one there and one on the tower at 17:30.
- **The light inside the cloud.** The grid of the light does not know the hollows. In one 550 m deep it was read 260 m farther out, which is still inside, and `crevice` darkened the place once more. Now it is read 2 m farther out for every m deeper than 250 m (`hollows.from`, `hollows.outward`).
- **Still there:** this hollow over the tornado at 19:40 can be seen as a dull patch, because it is really there. Its color went from (68, 67, 63) to about (72, 73, 71), beside (89, 91, 89) and (74, 81, 89). To fill it, the lumps beside the clear slot would have to be lower, and that changes the outline of the tower.

**Cost of the four corrections of task 2.25,** with that of the light on the tornado: the passes of the cloud at 1920×1080 on an Apple M4 Max in headless Chromium, 9 rounds with the versions in turn, before and now: 4.80 and 5.00 ms near the tornado, 4.53 and 4.70 ms at a wide one, 5.41 and 5.41 ms at dusk, 3.70 and 3.89 ms from the side. The old version a second time differed by up to 0.08 ms.

**Motion of the detail.** It turns counterclockwise around the mesocyclone, by 0.015 rad/s in the wall cloud and 0.004 rad/s in the tower, and climbs at 8 m/s, the third size of the underside at 3 m/s. The base turns with the tower since task 2.6b; one pattern gives way to the other between 1.9 and 2.4 radii of the wall cloud. In the anvil and the rain cloud it moves with the wind at the EL.

**Checks,** `tests/cloud.test.ts`. The limits were set before the values were tuned. The tests take the 12 generated days and 8 real soundings. All 20 real soundings passed with seeds 1 and 7, but this is too slow for every run. The results are the worst of all 32 days with seed 1.

| Check | Limit | Result |
| --- | --- | --- |
| Base under the tower against the LCL | 100 m | 46 m |
| Top of the anvil against the EL, median | 300 m | 50 m |
| Direction of the anvil against the wind at the EL | 15° | 11.6° |
| Bottom of the wall cloud against 0.55 LCL (0.7 before the research) | 100 m | 67 m |
| Middle of the wall cloud from the mesocyclone | 350 m; 300 m before its rim became lopsided on purpose | 323 m |
| Slot with `rfd` = 0: cloud on the arc behind the wall cloud | At least 80% of full | 84% |
| Slot with `rfd` = 1 | Less than 5% of that | Under 1% |
| Slot: change for every 0.1 of `rfd` | Never back, at most 25% | Within the limit |
| Rain of 1 mm/h or more with less than 200 m of cloud above | No place | No place |
| Rain of 10 mm/h or more with cloud lower than 4 km above the LCL, `rfd` = 0 | 95% | Within the limit |
| Change of the density over 5 m | 0.15 | 0.105, two days |
| Change of the density in 0.1 s, over whole storms with every change of phase | 0.05 | 0.036, four storms |
| Cloud outside the bound | None | None |
| Cloud on the way that a nearly level ray can go under the base, 20 days, 4 moments | None | None |
| Relief of the base 3.2 km beside the middle of the tower, median of 24 moments on both sides, deviation of the sizes up to 100, 100 to 400 and 400 to 1000 m | More than 1.5, 4 and 2 m; the first was 2 before the base became calmer | 1.7, 5.7 and 6.2 m |
| Lower edge of the wall cloud at 0.9 of its radius: range, mean change every 25 m | More than 80 m, 5 m | Within the limits |
| The same change 50 minutes later, as a share | 0.5 to 2 | Within the limits |
| Widest against narrowest radius of the wall cloud | More than 1.2 | Within the limit |
| Change of the density at the wall cloud over 5 m and in 0.1 s, 20,000 places | 0.18 and 0.05; the first was 0.15 before the torn edge | 0.163, the second within the limit |
| Base over a rope whose top has left the wall cloud, once the rope is gone | At most 200 m under the LCL; 100 m before the tiers | 167 m |
| Tail cloud, 20 days: under the base at five places up to 0.6 of its length | More than 100 m (less on days with a low base), not lower than the wall cloud with its lumps | Within the limits |
| Tail cloud from 0.1 to 0.55 of its length, strong day, 13 moments: density times height at the thickest place across it, and this against the thickest place farther out | More than 12 m and 0.2, set after the first results | 100 m and 0.57 since task 2.26; 77 m and 0.54 since task 2.25, before it 28 m and 0.35, before task 2.21 0.4 m and 0.13 |
| Open air between the tail cloud and the base at 0.1 and at 0.45 of its length, strong day, median of 13 moments | Less than 20 m, more than 50 m | 0 and 210 m; 170 and 270 m before the wedge |
| Tail cloud, the last 0.3 of its length, strong day, 13 moments: share without cloud, and moments with a piece of its own beyond a gap | 0.2 to 0.9, more than 2; set after the first results | 0.82 and 6 |
| Tail cloud of 40 seeds: longest against shortest, thickest against thinnest, most against least bent; change of each in 1 s | More than 1.3; less than 1% | Within the limits |
| Low cloud outside the mesocyclone away from the tail, 20 days | None | None |
| Relief of the tower in patches of 1.2 km, the 90th percentile against the 10th | More than 2 | Within the limit |
| Width of the edge of the tower, the 80th percentile against the 20th | More than 1.5 | Within the limit |
| `spread` on the side of the tower up to 1 km from the rain cloud, 20 days | 0.1 | Within the limit; before the change of the joint it was over the limit on all 20 |

Since task 2.3a the checks "nothing lower but the wall cloud" and "middle of the wall cloud" use the cloud without its tail, because the tail is low cloud outside the mesocyclone on purpose. Their limits are the same.

The limit for low cloud over heavy rain applied to `rfd` = 1 too at first. It was narrowed after the first results, because the slot removes low cloud on purpose, also where the hook falls.

**Cost on the CPU,** M4 Max, one thread, Node 24: `cloudAt` 0.19 µs on average and 0.24 µs where noise is needed, `cloudShapeAt` 0.17 µs, `cloudDistanceAt` 0.20 µs, `cloudFrame` 0.5 µs. The noise takes 55 ms, `createCloudField` 0.3 s with it. Since task 2.3a the noise takes about 140 ms (Bun); the other times were not measured again. The cost on a GPU has not been measured.

Whether the shape resembles a real storm has not been judged by a person yet.

### 2.4 Drawing the cloud

**Choice of the method.** One ray for each pixel of a smaller picture goes through the density of 2.3 in steps, and the full picture is put together over several frames.

| Taken from | What | How well it is known |
| --- | --- | --- |
| Schneider, [Nubis Cubed](https://advances.realtimerendering.com/s2023/), SIGGRAPH 2023 | A distance to the cloud makes long steps in empty air safe. The summed density toward the sun is kept on a coarse grid that is renewed over several frames, and only the nearest density is read directly | The slides were read |
| Wrenninge, Kulla, Lundqvist, Oz, SIGGRAPH 2013 | Light scattered many times is a sum of terms with less extinction and a flatter phase function | The paper was read |
| Stephens, lecture notes AT622, Colorado State University, section 15 | Two-stream approximation: a cloud without absorption passes 1 / (1 + (1 - g) τ / 2) of the light | Read |
| Karis (2014), Salvi (2016), Jimenez (2014) | Building a picture from frames, limiting the old picture by mean and deviation of the new one, noise for the start of the rays | General knowledge, the talks were not read again |

No code was taken from them.

**Where the code is.** Values in `src/config/cloud-drawing.ts`.

| File | What it does |
| --- | --- |
| `src/render/cloud-nodes.ts` | The density and the distance of `src/storm/cloud.ts` for shaders, the same formulas line by line. Places are relative to the mesocyclone, which the CPU subtracts with 64 bits |
| `src/render/cloud-light.ts` | `CloudLight`, the light in and around the cloud on a grid of 128×112×40 cells |
| `src/render/cloud.ts` | `Cloud`: the rays, the picture from several frames, the mesh in the scene, and the shadow for others |
| `src/storm/playback.ts` | `createStormRun` makes the `CloudField` in the worker, once for a run, and sends it with the run as `moment.run.cloud` |

**Steps of a ray.** A ray has at most 128 steps. In clear air it goes as far as `cloudDistanceAt` allows, near the surface 0.42 to 0.7 of the distance to it, another share in every frame, in the cloud as far as an optical thickness of 0.6 allows but not farther than the surface is behind it, and never less than 18 m or 0.25% of its distance. After 70 steps this least step grows with the square of the further steps. Of the steps that are farther than 2 to 4 km from the camera and not in the anvil, those after the 30th count too, see "The speed near a tornado" below. With the same share in every frame, 0.55, the ends of the steps were thin dark lines like cracks on the calm base against a low sun. A random share for every ray removes them too, but takes 1 to 3 ms; one for every frame showed no difference in the time of the frame (3 views, 7 rounds, M4 Max). Without the limit by the way to the surface a ray that touched the thin rim of the anvil, 18 km away, went on by about 270 m and past all of it. The rim hid about 2% of the sky where a fine integral gives 2 to 55%, and was a pale strip with a sharp border. The limit takes 0.3 to 1.2 ms at 1080p where the anvil fills the picture (two runs that differ, 4 and 6 rounds, M4 Max) and nothing measurable near a tornado.

Before that a ray had 110 steps of which none grew. Rays along the base, the anvil or the side of the tower needed up to 250. They ended in front of the cloud behind and showed the sky: bright slits between the tower and the rain cloud, cracks near the clear slot, thin gaps along the base, and a missing far side of the anvil from above. The density itself has no gaps there: a sum of `cloudAt` along the same rays lets nothing pass, and with 1500 steps the slits were gone. Most of the steps were lost under the flat base, which a ray now reaches in one step if no lowering is near. What is left of the fault: where a ray passes close below the ragged underside of the rain cloud, its late steps are long, and single pixels at that edge are rough.

**Optics.** Extinction 0.072 1/m at the density 1, asymmetry 0.866, no absorption: cumulus in OPAC has 0.054 to 0.122 1/m, about 0.85 to 0.87 and 1.0 ([Hess, Koepke, Schult 1998](https://doi.org/10.1175/1520-0477(1998)079<0831:OPOAAC>2.0.CO;2), Table 2). The anvil gets 0.02 1/m from its lower density.

**Light scattered many times.** With its published values the sum of Wrenninge et al. gave a thick cloud in the sun 2 to 3 times too little light. So our formula was fitted to a simulation of single photons in flat clouds with optical thicknesses of 1, 5, 20 and 100. The light toward the eye for one unit of sunlight, with the thickness τ toward the sun, is `HG(g) e^(-τ) + HG(0.85 g) e^(-0.3 τ) + c · 2.2 / (4π (1 + 0.035 τ))`. `c` is the cosine between the sun and the surface with its lumps, 0.4 deep inside. The typical error against the simulation is a factor of 1.4, without the light that thin clouds send back, which was left out of the fit; there clouds with τ around 5 come out too bright. With the published values the factor was 7.5. The simulation is not in the repository.

**Light from the sky and the ground.** The grid keeps three shares, 0 to 1: of the sunlight, of the light of the sky, and of the light that comes up from the ground, which knows the shadow on the ground. It moves with the storm and reaches from 34 km upwind to 110 km downwind; its cells are 0.4 km wide near the storm, 1.3 km at 35 km and 4 km at the far end, and 0.4 km high. A twentieth of it is computed in each frame, all of it after a jump. Creases of the surface get less of this light.

**Light from the horizon, task 2.6b.** Under the base the light of the grid is nearly even, and relief could not be seen. The strip of sky at the horizon that is open under the base on the side of the inflow, where it does not rain, now shines on it as 5° of sky from the direction `nodes.toOpen` [TUNE]. The fourth channel of the grid keeps how much of it arrives: one way 3° up, so it falls toward the middle of the base. The slope of the lumps toward it is in the texture of the noise, which has the slope at every texel. A surface that faces away gets 0.15 of it. It ends 1200 m above the base.

**What pays for the relief, task 2.6b:**

- Where the cloud toward the sun has an optical thickness above 50, on the underside above 20, the three places toward the sun are not read. The surface is taken as a plane there.
- Light is computed while more than 15% would pass. Deeper in, that of the last place is used.
- Shader code that is written out several times makes every ray slower, also those that never get to it, probably because the GPU runs out of registers. Written out twice, the pattern of the underside cost about 1.4 ms from every side, also from above. So patterns and places toward the sun are in loops.
- Within 8 km the shortest steps have random lengths. Steps of 18 m drew lines like the grain of wood on the small lumps.

**Haze.** The cloud has its `fog` off. A ray adds the haze up to the cloud. It also takes away the light that the air in the shadow does not send, in 8 steps before the cloud and 8 behind it, up to 60 km. This is drawn over the ground and the sky too, so the haze under the storm is dark. It costs 16 reads of the grid for a ray, and no new pass. How much of the haze is direct sunlight is a tuned share, 0.6 aside and 0.97 toward the sun.

**Depth.** The mesh `cloud` is drawn last, with premultiplied colors and a depth of its own in each pixel: the mean distance of what the ray saw, or before the ground where that is nearer, at 0.8 of its distance. The distance of the ground is that of the pixel itself: the ray belongs to a neighbor, and near the horizon the ground there can be several times as far. So solid things in front of the cloud hide it, and inside the cloud nothing special is needed. It writes no depth.

**The picture from several frames.** A ray stands for 3×3 pixels, another one of them in each frame. On a screen with 1.5 pixels or more for each of the page along a side (Retina) it stands for 4×4 [TUNE], `raySquare`. Until 2026-12-25 it was 2×2 on a usual screen. Every pixel then gets its own ray once in 16 frames, a quarter of a second, and each frame goes to another quarter of the square. The old picture is read where the place in the storm was one frame ago, so the motion of the storm and of the camera are both followed. The place is as far away as the cloud, the rain or the dust that the rays met. A pixel of the ground with little of them before it (`beforeGround`) is as far away as the ground: it holds only what the shadow takes from the light of the air on the way there, and that grows quickly toward the horizon. With the distance of a thin veil of rain it took the value of a row nearer to the horizon, and a black band ran below the horizon while the camera moved. Its values are limited to those around the new rays. It is dropped after a jump of the storm by more than 20 s, a new run, another position of the sun, another size, or a jump of the camera by more than 1 km.

**Fewer rays in calm tiles.** `cloudDrawing.calm`, `src/render/calm-tiles.ts`. The picture of the rays has tiles of 32×32. A tile in which every ray ends farther away than 8 km and where the tornado cannot be is calm: it gets new rays only in every other frame, in turn with its neighbors like the fields of a chessboard, and keeps the last ones in between. All tiles get rays in every frame while the view moves by more than a quarter of a pixel in a frame, while lightning is lit, for 32 frames after both, after a jump, nearer to the mesocyclone than 10 km, and on an overcast day. Frames with all rays use shaders without anything about tiles. In the others a mask in the depth keeps the rays out of the tiles that wait: a condition around the rays in their shader took 0.45 ms near the tornado, also for the rays that are followed. A ray keeps which of two frames in turn it belongs to, so the joining knows through which pixels it went. `calm=0` and `calm=1` in the address and the debug panel switch it.

**Rays in mixed order.** `cloudDrawing.mixedBlocks`, `src/render/ray-blocks.ts`. A graphics card with tiles gives each core whole tiles of the picture. The rays with the most steps lie next to each other in the rows above the horizon: at 720 rows the heaviest tile of 32×32 rays needs 2.7 to 4.3 times the steps of the mean one, so most cores waited. Now the rays are followed in blocks of 8×8 in mixed order, in a texture of their own, and a small pass puts them back. The picture is the same. With more than 150,000 rays, which is a large window with all rows, nothing is mixed: there it took more time than it saved, and the shaders are the ones without the mixing.

Measured for the 4×4 squares at 3456×1944 on the M4 Max, headless Chromium, WebGPU, seed 1 at 1230 s, both versions in turn, median of 5 runs of 20 frames, the whole frame:

| View | 2×2 | 4×4 |
| --- | --- | --- |
| 1.5 km southeast | 20.0 ms | 9.8 ms |
| 3 km northeast | 14.3 ms | 7.1 ms |
| 6 km southeast | 14.7 ms | 8.8 ms |
| 15 km southwest | 10.9 ms | 5.8 ms |
| Below the wall cloud | 19.3 ms | 7.8 ms |
| From above, 14 km up | 8.2 ms | 5.7 ms |

Another run gave 27.6 and 19.0 ms for the first two views with 2×2, so the clock of the GPU matters. On the real page at this size, 15 s from 1.5 km, 166 of 734 frames came late with 2×2 and none of 900 with 4×4. A picture taken while the storm plays, the camera turns by 30° per second or drives at 30 m/s differs from the settled one of the same moment by 0.5 to 0.9 of 255 on average (0.4 to 0.6 with 2×2) and by 3 at the 99th percentile (2 to 3). Two frames of a still picture differ by 0.23 to 0.28 (0.30 to 0.37). The brightness of the picture during the flashes of 15 s follows that with 2×2 within 0.13 of 255 on average.

**One ray for 2×2, 3×3 or 4×4 pixels on a usual screen,** the passes of the cloud alone at 1920×1080, M4 Max, headless Chromium, WebGPU, versions in turn, median of 7 rounds:

| View | 2×2 | 3×3 | 4×4 |
| --- | --- | --- | --- |
| Seed 1, 1230 s, 3 km, 15:00 | 6.5 ms | 4.4 ms | 3.2 ms |
| The same from 1.5 km | 7.9 ms | 5.5 ms | 4.0 ms |
| Seed 383, 1360 s, 3 km, 20:10 | 7.1 ms | 5.1 ms | 4.1 ms |

Two views were compared at rest and in motion, at 30 m/s with a turn of 30° per second. 3×3 is nearly the same as 2×2; enlarged three times, the rain has a faint mesh in motion, a little coarser than before. With 4×4 the edges of the funnel are softer. On 2026-12-25 the author chose 3×3 for the full level and 4×4 for the simple one.

**Tried on 2026-12-25 and not taken:** a coarser noise where its cells are smaller than a pixel saves 0 to 0.2 ms, because the small detail fades out with the distance already. Half precision (`shader-f16`): storing the values so gains nothing, computing with them saves 0.6 to 0.9 ms near a tornado, but the values chosen in three views spoiled the picture in three others, and TSL has no such type in 0.188, so the shaders would have to be rewritten after they are built.

**The whole frame after the work on speed,** measured in the same way, median of 4 to 7 runs. The page has to contain only one scene: the first measurements of this work drew a second one next to it and were 4 to 5 ms too long.

| View | 1920×1080, 2×2 | 3456×1944, 4×4 |
| --- | --- | --- |
| 1.5 km southeast | 10.1 ms | 10.1 ms |
| 3 km northeast | 7.5 ms | 7.3 ms |
| 6 km southeast | 8.4 ms | 9.4 ms |
| 15 km southwest | 6.5 ms | 6.3 ms |
| Below the wall cloud | 9.0 ms | 7.9 ms |
| From above, 14 km up | 4.2 ms | 5.7 ms |

Nearly all of it are the rays of the cloud and the funnel; ground, grass and rain take less than 1 ms each. On the real page at 3456×1944 no frame of 3 times 15 s came late: 1.5 km, under the wall cloud and 3 km. All of this is headless Chromium on the M4 Max, not a screen, and says nothing about other machines.

**The first flash** was a jerk of 25 to 29 ms on the CPU, because the shaders of what had been hidden were built in the middle of the game. Now `view.ts` draws everything hidden once, together with the first moment of the storm, and the frame is drawn over it (`drawHidden`). A new flash still takes 10 to 15 ms for its lines in one frame, which fits into 16.7 ms here.

**Exposure under the cloud** (`src/render/exposure.ts`, values `opening` in `src/config/sky.ts`). With the exposure of a clear day the field 6 km from the storm was nearly black. Now the exposure of 2.2 is multiplied by an opening:

- **Light.** The CPU computes the share of the light of a clear day that arrives at the camera and at 6 places 1.5 km around it: a sum of the large shape of the cloud, without noise, toward the sun and in the 6 directions of the sky that the grid of the light uses, with the same formula for what passes. Nothing is read back from the GPU.
- **Rule.** The opening is `(0.5 / share)^0.5`, and 1 where the share is above 0.5. So outside the shadow and with `cloud=0` the exposure is exactly that of 2.2. Under the storm the picture stays darker than outside. At night the limit `darkest` holds for the light under the cloud too.
- **Time.** The opening follows with a delay, 5 s toward the dark and 2 s toward the light, in seconds of the storm if it plays faster than the clock. It has its value at once in the first frame, after a jump of the storm by more than 20 s or back in time, after a jump of the camera by more than 1 km, with a new run or another sun, and while the storm stands still, so a picture with `pause` depends only on the address.
- **Direction.** It does not depend on where the camera looks, so turning changes nothing.

The medians in this table are from before 2.4c, which changed the light of the field and the tone.

| Place, storm of seed 1 | Share of the light | Opening | Median of the field on the screen, before and after, of 255 |
| --- | --- | --- | --- |
| 6 km, 1230 s | 0.07 | 2.7 | 7, 31 |
| 6 km, 640 s | 0.07 | 2.7 | 18, 51 |
| Near the base, 1230 s | 0.05 | 3.3 | not in the picture |
| 15 km, 1230 s | 0.12 | 2.0 | 22, 44 |
| 15 km, 20:30 | 0.44 | 1.06 | 30, 32 |
| 6 km, 13:30 | 0.10 | 2.2 | 21, 46 |
| 6 km, 20:55 | 0.26 | 1.4 | 3, 5 |
| 40 km, 1230 s | 0.99 | 1 | 92, 92 |

The largest opening found is 5.5, under and in the middle of the storm. There the strip of sky at the horizon toward the sun becomes nearly white, with a 95th percentile of 239 above the horizon, but at most 0.01% of the pixels there reach 250 in all colors. At dusk the field under the storm was still nearly black; 2.4c changed that.

| Check | Limit | Result |
| --- | --- | --- |
| Share against a sum of `cloudAt` in steps of 50 m, 20 places, mean difference | 0.05 | 0.033, at most 0.29 at the edge of the shadow |
| Change of the opening for 30 m of the way under the storm | 3% | 0.7% |
| For 50 m up through the cloud | 10% | 6% |
| In a second while the storm passes over the first place | 3% | 0.6%; at two others 1.0 and 1.6% |

When the limits were written down, the light and the opening at 13 places, among them those of the table above, and the agreement with the sum there were already known. The changes in the last three rows were not. On an M4 Max it takes the CPU 0.1 ms per frame in Chromium, median of 400 frames, and the GPU nothing. In the benchmark this is part of the CPU time of the frame, but of no pass.

**For tasks 2.6 and 2.7:**

```ts
const cloud = view.cloud;                       // null with ?cloud=0
cloud.shares(offset)                            // { sun, sky }, 0..1, left on a level surface at an offset from the camera, m; { low, shadow }: see 2.4c
cloud.nodes.placeOf(position)                   // from the scene to a place around the mesocyclone: east, north, up
cloud.nodes.densityAt(position)                 // cloudAt in a shader
cloud.light.sample(place)                       // { sunThickness, sky, ground, side }
passing(sunThickness)                           // share of the sunlight that arrives, for the light of drops and dust
```

- **Funnel and dust:** done in task 2.6, with rays of their own.
- **Rain curtains:** done in task 2.7, after the loop of the cloud.
- **Lightning** is added to `source` in `#trace`, task 2.7. The grid cannot take it, because it needs 20 frames.

**Passes.** `cloud` is a pass of its own among the times under Dev and in the benchmark. It contains the grid, the rays, the picture and the mesh. `cloud=0` in the address leaves out all of it with its shadows, also in the benchmark, whose report then has `cloud: false`, a warning and another file name.

| Check | Limit, set before | Result |
| --- | --- | --- |
| Density on the GPU against `cloudAt`, 28 moments, 115,000 points | 0.03 | 0.007 on the M4 Max, 0.00002 with SwiftShader |
| Distances of the large shape | 0.2 m + 10⁻⁵ | 5% of that |
| Sunlight left on the ground against a sum of `cloudAt` in steps of 50 m, 500 places, mean difference | 0.04 | 0.033 |
| The same, 90th percentile | 0.15 | 0.010 |
| First picture after a jump in time against that of a cloud that has drawn nothing else | 0.001 | Within the limit |
| Pixels in the middle of a thick cloud that let more than 10% pass, 5 runs of 4 days, 3 moments, 5 views each | 0.1% in every view | 0; before the change of the steps up to 20%, and too many in 53 of 75 views |
| Pixels below the horizon where the ground hides the shadow in the air, from 2, 300 and 3000 m, 8 frames each | 0 | 0 |

All of them pass on WebGPU and WebGL 2. The mean of the shadow is close to its limit because of about one place in 20, all at the edge of the shadow, which is blurred, mostly outward. Inside and outside it agrees.

**In motion,** measured on the M4 Max: a picture taken while something moves was compared with the settled picture of the same moment, in steps of 255. From 6 and 15 km on the ground and from 300 m up, while driving at 30 m/s, turning by 30 and 90° per second, flying at 300 m/s and with the storm 20 times as fast, the mean difference is 0.5 to 0.9 and the 99th percentile 3 to 9; standing still it is 0.6 and 4. Two frames of a still picture differ by 0.15 on average and by up to 60 in single pixels on thin bright gaps. In the pictures there were no traces of the old place. Nobody has watched it on a screen yet.

**Measured** on an Apple M4 Max in headless Chromium, 1920×1080, storm of seed 1 at 1230 s, playing. "Added" is the whole frame in one pass with the cloud minus the same without it, 40 frames drawn in a row, median of 5; "pass" is the time of the pass `cloud` alone, which on this GPU contains waiting, see 2.5.

| View | Added, WebGPU | Pass, WebGPU | Added, WebGL 2 |
| --- | --- | --- | --- |
| From the field, 6 km | 3.7 to 4.1 ms | 5.0 to 5.9 ms | 4.0 ms |
| From the field, 15 km | 3.5 ms | 5.3 to 5.5 ms | 3.4 ms |
| From the field, 40 km | 2.0 ms | 3.5 to 3.9 ms | 2.3 ms |
| Below the base | 3.8 ms | 5.5 to 5.7 ms | 4.0 ms |
| Inside, 4 km up | 1.4 ms | 3.4 ms | 1.4 ms |
| From above, 14 km up | 2.7 ms | 4.9 to 5.1 ms | 2.8 ms |

By the added time the cloud keeps its 5 ms here, by the time of the pass it is up to 0.9 ms over. All of it is below 7 ms. After a jump the whole grid takes 4 ms once. The table was measured before the detail of 2.3 was changed. Both versions were then measured in turn, twice each. The cloud added 3.4 to 3.5 ms at 6 km with the change and 3.4 to 3.5 without it, 3.3 to 3.4 against 3.0 to 3.1 at 15 km, 2.0 to 2.1 against 1.8 at 40 km, 3.2 to 3.3 against 3.1 to 3.2 below the base, 1.1 to 1.2 against 1.0 inside, 2.6 to 2.7 against 2.2 to 2.3 from above, and 2.5 to 2.6 against 2.3 from the west, toward the new heads. The frame without the cloud was 0.1 to 0.2 ms longer in the runs with the change too, which it cannot cause, so differences of this size are not certain. The unchanged version gave up to 0.7 ms less than in the table. The new steps and the new joint were measured in turn with the version before them, three times each, the whole frame with the exposure under the cloud: WebGPU 0.14 ms more below the base, elsewhere between 0.18 ms less and 0.02 ms more; WebGL 2 0.16 ms more below the base, elsewhere up to 0.4 ms less. **This is an M4 Max. It says nothing certain about the target, an RTX 3060,** and other Macs were not measured.

**Task 2.6b against the version before it,** in turn, the whole frame at 1920×1080, WebGPU, M4 Max, headless Chromium, 12 frames in a row, while other work ran on the machine. The first number compares the fastest quarters of the runs, the second is the median of the ratios, with the final values, 16 pairs on WebGPU and 12 on WebGL 2:

| View | WebGPU | WebGL 2 |
| --- | --- | --- |
| Below the wall cloud | -0.2, +0.3 ms | +0.5, +0.3 ms |
| 3 km northeast | -0.2, +0.5 ms | +0.4, +0.2 ms |
| 6 km east | -0.3, -0.1 ms | not measured |
| 40 km southwest | -0.3, +0.5 ms | not measured |
| From above | +0.2, +0.3 ms | -1.4, -0.9 ms |

The limit was 0.6 ms more. Two pages with the same old version differed by about 0.5 ms and in single views by up to 1.9 ms, so these numbers are uncertain by as much. The time of the cloud alone was not measured again.

**Purple soil from 3 km up** is not a fault of the colors. Bare soil sends about 2.1, 1.4 and 0.8 kcd/m² in red, green and blue, and 6 km of haze make it 2.3, 2.0 and 2.2: red and blue with less green is purple. It is there before the tone mapping, which adds a little saturation.

### 2.4c Contrast, color and light

The author found the picture pale and chose two pictures as a style. On 2026-12-25 he agreed to three changes and to some loss of realism for them. Only the drawing changes: the storm, the maps of the rain, the radar, the rain for the game, the shape of the cloud, the sun and the exposure are as before. Values are in `src/config/cloud-drawing.ts` (`lowSun`), `rain.ts` (`rainDrawing`) and `sky.ts` (`toneMapping`).

**Veil of rain.** `RainNodes` draws `veil` = 1/3 of the extinction [TUNE], so the strip of sky under the base and slanting shafts are seen. All of it is drawn above the base, between 0.55 and 1.1 of its height, where gaps and loose pieces of the far side of the storm would be seen, and in the core, from 2e-3 to 3.5e-3 1/m, about 40 mm/h. The rain shades itself with all of the extinction. A ray ended when 1% of the light would pass, before 0.5%, because the thin veil made the core about 1.4 ms slower. Since 2.20 it is 0.25%, see there. Since 2.34 this holds only for what stands before the sky: rays that end at the ground have all of the rain before them. With `rain.veil.value = 1` the rays agree with the map; the tests compare them like that.

**Light strip under the base,** after the tornado research, agreed on 2026-12-25 [TUNE], `openStrip` in `src/config/rain.ts`. Rain scatters mostly forward, so in front of an open sky it glows in the color of that sky. Before, the rain behind the storm had only the dim mean light and was a gray wall. `#behind` in `rain-nodes.ts` reads once for a ray how open the sky is 9 km behind the mesocyclone, 500 m high, from the grid of the light, and the color of the sky there at a slope of 0.05. The glow fades away from the horizon over a sine of 0.1, and rain in front of the storm does not get it. The rain around a place takes 0.65 of it, so dense shafts are darker than the gaps. Since 2.20 all of the rain along the ray weakens it too. So there is no strip on the side of the heavy rain. The shafts have more contrast, 2.35 instead of 2, and the drawn curtains hold about a sixth more rain than the map (a tenth before), because then they let through as much light as the smooth rain. The map and the radar are the same as before.

**Low sun** [TUNE]. From -1° to 45° of the sun, complete from 3° to 27°, a share of the sunlight, 0.16 to 0.26, comes in under the storm from the side of the sun, 8° steep, in a warm color, see 2.4d. `side` of the grid says how much of it arrives, so the cloud shades it and there is a terminator. To that end `nodes.toOpen` turns from the inflow to the azimuth of the sun. It lights undersides and the wall cloud, not walls above the base: there a young tower in the shadow of the anvil looked like a bright square. Of the real sunlight only 0.2 is left on the underside then, because near sunset it made the base as orange as the sky.

| Shared function of `CloudLight` | Gives |
| --- | --- |
| `fromHorizon(smooth, rough, side, sunny?)` | Light of the strip of sky at the horizon and of the low sun on the underside, klx. The wall cloud in `funnel-nodes.ts` uses it too, or a disc is seen around the funnel |
| `shade(light, sky)` | Light of the sky and the ground in the color of the shadow, see 2.4d |
| `direct(under)` | Share of the real sunlight that is drawn on the underside |
| `onField(side)` | The light of `fromHorizon` for the field, klx |
| `besideSmall(side)` | The part of it from the strip of sky, for the shadow of a small cloud on the field under the storm, klx, see 2.34 |

**Field.** `Cloud.shares` also gives `shadow`, 0 to 1, how much a place is in the shadow of the storm, and `low`, the light from the side there. Plants get 0.12 to 0.9 of the light of the strip (0.35 to 0.9 before 2.34, which lost the shadow of the storm), because they stand upright, and at least 0.05 of the light of the open sky. In the shadow 0.7 of their color is that of straw: green grass in blue light was emerald. Rain at the camera weakens the light from the side.

**Gaps.** Vapor up to 200 m from the walls of the cloud, 0.3 to 5 km above the base and only under much cloud, closes a gap of about 200 m between the tower and the cloud beside it. A hard piece of blue sky was seen there. It is only where 700 m to the left and to the right of the place the farther cloud is less than 350 to 600 m away [TUNE]: at the free edge of the tower it was a pale strip, seen from the north to the east. The steps of a ray only add up how much vapor there is, in up to four parts of its way. The two places beside it and its light are read after the steps, once for each part, and only for rays that see the sky. One place for all of the vapor of a ray, and parts of half the size, 60 instead of 120 m of the densest vapor, showed the blue gap again. It took 0.7 to 0.85 ms from 3 km before this and 0.4 to 0.6 ms less now.

**Grading** after AgX: contrast around 0.52, more saturation for pale colors and 0.85 for strong ones, so that the sky and the sunset do not get garish, cool shadows and warm lights. The values follow the sun, see 2.4d.

**Steps of the rays.** The thin veil showed a grid of dots in front of a bright sky. Where rain takes 0.2 of the light or more, a new ray now has a share of 0.1 in its pixel and not 0.3. The deviation from the mean of 4×4 pixels, 3 km from the northeast at 18:30, fell from 2.2 to 1.0 at the left and from 1.3 to 0.7 at the right. Four times as many steps gave the same.

**Flashes.** The new contrast made the changes larger: at 20:45 one cell had 4 flashes a second. So `glowLimit` is 0.8 and not 1.2, the line of a channel has a brightness of 6 and not 9, and its glare is 0.6 of what it was. Then the calculation of 2.7 was repeated: 5 places, 60 s each from 1244 s of the storm, WebGPU. The most in any cell is 3 a second.

**Cost** on the M4 Max, 1920×1080, WebGPU, the whole frame against the same code without this task, both in turn, while other programs used the GPU. The same version opened twice differs by up to 0.5 ms.

| View | More than before, ms, medians of the runs |
| --- | --- |
| 3 km northeast | 0.35 to 0.46 |
| 6 km southeast | 0.09 to 0.26 |
| 1.3 km, looking up | -0.06 to 0.76 |
| Core of the rain | not known: -0.14 in one run when a ray ended at 2% of the light; the only run with 1% was disturbed |
| 15 km southwest, southeast | 0.18 and -0.02, one run |

The limit was 0.2 ms, and from the northeast it is not kept. Where the time goes there was not found; the optimization is a task of its own. Runs in which the frame took twice the normal time are left out.

### 2.4d Colors that follow the sun

The author found the storm still too gray and chose on 2026-12-25 from drawn variants: teal shadows by day, passing to gold light with violet shadows toward sunset. On the same day he accepted the colors in pictures from 18:30 to 20:45, and after the tornado research a duller teal, see "By day" below. `src/config/mood.ts` has a mood for some heights of the sun, and `moodAt` in `src/render/mood.ts` passes smoothly from one to the next. `Sky` sets them as uniforms, `sky.mood`, together with the sun.

| Height of the sun [TUNE] | Time on the day of the start | Mood |
| --- | --- | --- |
| 45° and more | until 16:45 | Noon: teal, with more contrast and light on the field, because the storm has no warm side then |
| 28° to 15.5° | 18:13 to 19:18 | Day: teal |
| 10.5° | 19:44 | Evening: blue, because halfway teal and violet made gray |
| 5.5° to 3° | 20:12 to 20:25 | Gold light, violet shadows |
| -1.5° and less | from 20:51 | Night: the colors of 2.4c |

A mood has the color of the light in the shadow of the storm, the strength and color of the low sun, the strength of the strip of sky on the field, and for the whole picture contrast, saturation of pale colors and the tint of shadows and lights. Most of the color is in the shadow of the storm, which leaves the open sky and the fields alone. It ends where 0.65 of the light of the sky arrives, and on the cloud between 2.5 and 8 km, so that the anvil stays white and blue from afar.

**By day** `dayColors` in `src/config/mood.ts` replaces the color of the shadow, the saturation of pale colors and the tint of the shadows. A strong day has a teal a little duller than that of the table, a weak day gray-blue; from 1000 to 1800 J/kg of CAPE one passes into the other [TUNE]. The day of the start has 1894 J/kg. The brightness of the shadow stays that of the table. This is complete from 16° of the sun on and ends at 10.5°, so the evening and the night are the same on every day. `view.show` gives the CAPE of the storm to `sky.mood.setDay`. The strength of the storm decides the color as a matter of style: there is no measurement behind it.

**Funnel.** Its shaded side has the hue of the light that the cloud beside it gets: that of the sky and the ground in the shadow, plus a share `funnel` of the sunlight there [TUNE]. The brightness stays its own. 0.9 of the light from the horizon has this hue on that side too. With a color of its own the funnel was blue in a red cloud at 20:45.

**Checks.** `tests/mood.test.ts`: no value changes by more than 0.05 while the sun sinks by 0.2°, about a minute, on a weak, a strong and a day in between. In pictures from 15 km southwest at 13:30 the saturation of the open sky is 0.35 (0.34 before), of the lit edge of the cloud 0.09 (0.07) and of the field 0.41 (0.41). The calculation of flashes of 2.7 was repeated with these colors: 7 views 1.5 to 9 km from the tornado, 18:30, 19:45, 20:15, 20:30, 20:45 and 21:12, 60 s each, WebGPU. The most in any cell is 3 a second.

### 2.6 Funnel, dust and rope

The code: `src/storm/funnel.ts` has the shape for the CPU, `src/render/funnel-nodes.ts` the same formulas and the ray for the GPU, `src/render/funnel-rays.ts` the pass, `src/render/debris.ts` the pieces, `src/config/funnel.ts` the values. Nothing has a memory: everything follows from the state, the seed and the time.

```ts
const frame = funnelFrame(cloudFrame, windFrame, state);  // null without a tornado and while it is too weak to be seen
funnelDepthAt(frame, place)                      // m inside the drawn funnel, less than 0 outside; place as in cloudAt, from the mesocyclone
drawnRadius(z, frame)                            // m, funnelRadius with the stretch down to the ground and the width of the picture
widthAt(z, frame)                                // width of the picture as a share of that from the pressure
swirlAt(frame, noise, place)                     // detail of the surface, -1..1
dustAt(frame, place)                             // shape of the dust, 0..1; its density is this times frame.dust.strength
cloud.funnel.probe(place)                        // the same in a shader
cloud.funnel.shown                               // the frame on the screen
```

**Shape of the funnel.** The vortex lowers the base of the cloud by `vm² F(r / rm) / g`, with `F` from section 6. Its subvortices are not in this and are not drawn, see task 2.13. So by its pressure a tornado has the radius `funnelRadius`. Over the outer 35% of the wall cloud, or of the collar, the lowering ends with a smooth step, so the funnel goes over into the wall cloud without an edge. Where it is less than 8 m there is no funnel, and between 20 and 70 m the drawn funnel gives way in scraps to the base of the cloud with its own relief.

**Width in the picture,** after the tornado research, agreed on 2026-12-25 [TUNE]. `widthAt` changes only what is drawn. A funnel with an `rm` below 150 m is slimmer, down to 0.75 at 20 m. A wide one, from 80 to 180 m of `rm` on, opens toward the cloud in the upper half of the base height, at the base by a share of 0.1 to 0.5 that is drawn for every cycle. A tip in the air is pointed over 130 m. Below the flare the width of a wide funnel is that from the pressure. Beyond an `rm` of 300 m it becomes a wedge without a flare, see 2.11.

**Down to the ground.** Decision of the author, 2026-12-25: a mature tornado visibly stands on the ground. The pressure alone does not do this for most of them: seed 1 ended 49 m above the field at 61 m/s. So the picture, and only the picture, stretches the lower part. A lowering `d` is drawn at the depth `d / (1 - s d)`, which is `d` near the cloud. `s = max(g / (vm² F(0.25)) - 1 / base, 0)` gives the column a radius of 0.25 `rm` at the ground. `s` grows with a smooth step from 0 at `vm` = 30 m/s to all of this at 44 m/s [TUNE], and is 0 where the pressure does it alone, so strong tornadoes keep their shape. In the rope stage the share of `s` that applies is that of the speed with which the stage began (`ropeSpeeds`), although the wind gets weaker, so a rope that stood on the ground stays there and the tip draws back evenly while it dies. A funnel that never reached the ground gets shorter with its wind, by up to 43% in the runs of the test. The wind, the pressure, the danger, `funnelRadius`, `touchdownSpeed` and `golden.json` do not change. The debug panel and the map of the viewer still show the length from the pressure.

- Five tornadoes needed 10 to 53 s from two thirds of the base height down to the ground. Seed 1 of the moderate day: 18 s, down at 1146 s.
- One with a `vm` below about 40 m/s stays in the air. A thin column of dust winds up to its tip once it hangs down by about 140 to 230 m.

**Rope.** `axisAt` in `src/storm/wind.ts` adds three bows to the tilted axis, `sin(k pi z / base)` with `k` = 1, 2, 3, of 0.14, 0.11 and 0.05 base heights [TUNE]. The direction of each is drawn for every cycle and turns by 0.02 rad/s, so ropes have different shapes and move slowly. The bows are 0 at the usual tilt of 0.15 and complete at the tilt of 1.2. They move neither the foot nor the top. The wind, the pressure, the funnel, the debris and the map of the viewer have the same axis. The wind at the ground does not change. The shaders compute the bows with a series (`bowsAt` in `src/render/wind-nodes.ts`): the sine of SwiftShader was too coarse for a core of 22 m, 1.27 times the limit in the table below.

**How long the rope is** follows from `phases`, section 5, which was changed for this in task 1.4a. On the day of the start (seed 1) the stage begins with `vm` = 55 m/s. In task 1.4a the funnel hung by its pressure 526 m below the base, then of 698 m, for 70% of the stage; since the wind of the rope is weaker, most of its length comes from the stretch. It is drawn down to the ground for this time, and is 42 m wide in the middle from the half of the stage on. The top is at most 0.75 of the radius of the wall cloud from its center. Farther out the lowering of the base ends (see above), and a rope would be cut in the middle.

**Dust.** The wind of the tornado at the ground, with the inflow, is `vm * 1.12`. From 20 m/s on it lifts dust [TUNE]. The strength is half a start that is complete 5 m/s above this threshold, so that a weak whirl is seen too, and half the power 0.35 of the flux of soil after B. White (1979), `u³ (1 + t/u) (1 - t²/u²)`, relative to that at 95 m/s [TUNE], so a moderate tornado has thinner dust than a strong one. The formula and the thresholds of Gillette et al. (1980) are quoted from memory and were not checked against the papers. The cloud reaches as far as the wind is above the threshold, at most 3 `rm`, is 25 m high in the weakest wind and gets 1.7 m higher for every m/s, at most 250 m more, times a share for the ground, and opens upward. A part climbs around the vortex. In the picture waves and tongues that turn with the vortex make its height and density uneven.

**Dust by the kind of ground** [TUNE], `grounds` in `src/config/funnel.ts`. The research says that over plants there is little of it, gray-brown and see-through. The author compared this with the dust before and chose that one on 2026-12-25: a low and denser skirt, at most 0.0068 1/m, against the research and for the picture. Its color was too red against the cold light under the storm, so on the same day he chose from three versions (`gray` 0.4, 0.65 and 0.85) the middle one: still a little warm, but nearer to the gray-brown of the research. Bare or ploughed soil gives 0.014 1/m, 2.1 times as high, and may hide the lower funnel. `funnelFrame` takes the kind as its last argument. There is no map with bare fields yet, so the game uses only `grass`.

**Detail.** Two patterns of the noise of the cloud turn with the wind at their radius, each for 8 s and half of that apart. Each begins anew while the other one is seen, at a place drawn from the seed and the number of its life. So nothing winds up or jumps, and a jump in time gives the same picture. The noise lies in faint bands across the column, with a finer copy of itself and two waves that push them together and apart (`swirl`); before the research these were long strands that climbed with the wind. It moves the surface by up to 0.07 of the radius on the column, less near the ground, and by up to 40 m up and down where the funnel leaves the cloud. Slow waves make the column lopsided and oval, within the limit of the outline below. That limit also keeps the outline of the column fairly straight: more sway would need another axis, also for the wind. Outside the surface hang torn wisps (`wisps`), up to 0.8 of the radius and 95 m from it, most of them low on the column and at the cloud, few in the middle [TUNE]. They reach beyond the outline of the test below, which is drawn without them and allows the wider edge at the ground (`blurs`).

**The ray.** `clear` and `cloudBox` do not know the funnel, unlike planned in 2.4. Down to the ground the box would have made the cells of the light grid larger and so changed the accepted light of the cloud. Instead there is a pass before the rays of the cloud, only in the rectangle of the picture that contains the tornado. Its rays go through an upright cylinder around the leaning axis with at most 96 steps of 2 to 12 m or more. In the second half the steps are long enough to reach the end. `#trace` puts the result before the cloud if the ray goes up and behind it if it goes down. In heavy rain at the camera `rain.limit` ends these rays too. A funnel thinner than 0.6 of the distance between two rays is drawn this wide and more transparent, so a thin rope gets fainter instead of breaking into pieces.

**One pass with the light.** The rays through the tornado are drawn together with the cells of the light grid (`CloudLight.addBeside`), into rows below the cells of the same texture. Alone, each of the two passes kept few cores busy and the next one had to wait for it. After a jump all cells are drawn first, so the tornado gets the new light at once; otherwise it sees new light one frame later than the cloud, once in 20 frames.

**Light.** As for the cloud, but the way to the sun is that through a cylinder, and farther on the grid of the light. For the style that the author chose there is a light without a physical source, `funnel.key` [TUNE]: a share of the sunlight from the side of the sun and of the brightest horizon, also where the cloud hides the sun. It makes one side of the funnel and the dust cream. The other side keeps 0.42 of the light of the sky and has the color of the cloud beside it, see 2.4d. With the sun at the side this gives a warm strip and a deep shadow, with the sun opposite a dark silhouette: only 0.03 of the light behind thin cloud comes through. Young funnels get less of the key, and so do thin ropes, but these at least a share all around, more before the cloud than before the bright sky, so that they do not get lost. The grid does not know the strip of sky under the base: its lowest direction is 28° up. So walls get the light of 4° of sky at the horizon in addition [TUNE]. Without it the funnel and the dust are nearly black. The dust is a matte body with 2.2 times the color of the soil over grass, made much grayer, lit by `sky.irradiance` with the shares of the grid. A flash lights the funnel and the dust with twice `lightning.inAir`, and the base around the funnel with `lightning.inCloud` like the rest of the cloud. The debris gets it through `cloud.shares`.

**The same with a high sun, task 2.25** [TUNE]. At 15:30 a tornado was cream on one side and almost black on the other, with a hard line between them, under an evenly lit cloud. This was not right. The sun stood 59° high in the southwest, behind the whole storm: the optical thickness toward it is about 660, and 2% of its light arrives, as light without a direction. `funnel.key` still gave 40% (`key.least`), and the other side was made dark for contrast, with 0.42 of the light from above and 0.03 of that of the horizon. These values are made for a low sun, which shines in under the cloud: at 19:15 and 20:10 91% and all of it arrive. Now, as the sun climbs from 27° to 45°, they change to 0.15, 0.65 and 0.25 (`funnel.highSun`). One side is still the lighter one, for the style. Below 27° nothing changes, and where the sun reaches the tornado its dark side stays dark. This task left the light on the dust as it was, see the next paragraph.

**The dust with a high sun, task 2.27** [TUNE]. Accepted by the author on 2026-12-26, the darker of two variants. After task 2.25 the dust of the same tornado was still orange on one side and almost black on the other. With its terms switched off one at a time, the cause was `funnel.key` again: it is nearly all of the light on this dust, and the side turned away got only 0.12 of it (`dust.darkKey`).

First both sides were made nearly the same, with `key.least` 0.25 and `darkKey` 0.7. The author rejected this on 2026-12-26: the difference between the sides gave the dust its volume, and without it the dust was flat. He wants the volume, less orange, and a dark side that is not quite black.

The orange comes from two warm colors, that of the soil times that of the key. Without the color of the key the dust turns mauve; without that of the soil it gets the cream of the funnel. So now, between the same 27° and 45° (`funnel.highSun.dust`):

- the soil loses 0.75 of its color in the key, at the same luminance (`paler`), all of this on the light side and nothing on the dark one, which would be olive else;
- `darkKey` goes from 0.12 to 0.2, and the passage between the sides begins at a cosine of -0.6 instead of -0.35 (`edge`), which makes it softer;
- `key.least` goes from 0.4 to 0.38, because the softer passage makes the light side a little brighter.

The more sunlight arrives, the less of this applies, and with all of it nothing changes. No texture lookups or steps were added; the GPU time was not measured.

| View 09 of 2.9, thick dust | Light side, sRGB and luminance | Dark side | Ratio |
| --- | --- | --- | --- |
| Before | 97, 89, 72; 0.102 | 33, 37, 36; 0.018 | 5.6 |
| Rejected | 86, 80, 66; 0.082 | 67, 64, 53; 0.051 | 1.6 |
| Now | 95, 92, 77; 0.107 | 45, 47, 42; 0.028 | 3.9 |

- Every quarter of an hour from 16:45 to 18:15 the dust changes without a visible jump. Below 27°, views 06 and 08 and seed 1 at 18:30, 19:15 and 20:10, the pictures are the same as before, but for the differences that two pictures of one version also have.
- Also looked at: 09 from three other sides and at 11:30, the dust before the funnel comes down (1120 s), a wide tornado, whose dust stays dark, and, in a build for the trial only, bare soil and a sun that reaches the tornado. No tornado was found that a high sun really reaches, so the last was forced. Over bare soil the dark side is now of a stronger brown than the light one; the game does not use this ground yet.
- Nobody has watched it in motion.

**With the rain.** `RainNodes.between` replaces `addTo` of 2.7. It gets the cloud and the tornado, each with its own mean distance, and gives the light of the rain and what the rain before each of them lets through:

```ts
const rain = this.rain.between(cloud, vortex, vortexFirst, ray, phases);  // { light, seen, passed, beforeCloud, beforeVortex }
cloud.throughTornado(distance)                   // share of the light from this distance that the tornado lets through at this pixel
```

- So rain is before the tornado, between it and the cloud, and behind both. A step of the rain ends at the tornado. Without this a step of 900 m and more took rain from behind the dust to its front.
- Rays that end at the tornado have a short way, so they had shorter steps than their neighbors, found more of the narrow shafts, and drew a bright rim around the dust. Now each ray decides by chance whether it takes the short steps up to the tornado, more often the more the tornado hides. Where there is no tornado the steps of the rain are those of 2.7.
- A channel of lightning is multiplied by `throughTornado`, so one behind the tornado does not shine through it.
- The ground at the horizon would be a bright line under the dust. How that is avoided everywhere is in 2.7, "The horizon in rain".

**Debris.** 900 plates of 0.3 to 2.5 m fly from `vm` = 35 m/s on [TUNE]. The path of each is a formula of its number and the time in the vertex shader. They are drawn between the ground and the cloud, and without a pass of their own: that cost 0.3 ms even while nothing flew. Beyond about 1 km they are smaller than two pixels.

**Checks.** The limits were set before the first run. `tests/funnel.test.ts`, `tests/browser/storm-nodes.spec.ts`, WebGPU and WebGL 2, SwiftShader:

| Check | Limit | Result |
| --- | --- | --- |
| Depth in the funnel, GPU against CPU, 23 moments, about 4000 points each | 0.2 m + 0.5% | 45% of that |
| Radius against `drawnRadius`, from 0.1 `rm` on | 0.2 m + 3% | 10% of that |
| Density of the dust | 0.01 | 1% of that |
| Outline in the picture against `drawnRadius`, 1, 3, 6 and 15 km, 3 directions | detail and edge, 3 m + 5% and one ray; outward the edge where it is softest (`softness`), up to 8 m more on a wide funnel, 25 m at the ground. Without the wisps and the dust | no ray outside |
| Opacity of a rope of `rm` 7.5, 12 and 25 m along its axis, relative to that of its thickness | 0.5 to 2 | 0.93 to 1.55 |
| Rope of 3 days with 25 seeds each, every second: in one piece from its tip to the base; until 70% of the stage at least 90% of its first length if it stood on the ground, else at least half of it; from 50% on at most 100 m wide and a fifth of its length; the tip never goes down; the top in the middle of the collar | | Within the limits |
| Rays from 2 to 1500 m up to the axis that see through the funnel | 0 | 0; 23 of 500 in the worst view before the steps were changed |

| Rain before a tornado and a cloud at 3.3 and 7.1 km, in both orders, against the map of the radar, 1600 rays: mean difference | 0.03, as in 2.7 | 0.019 |
| The same, 95th percentile | 0.1, as in 2.7 | 0.081; 0.101 before the shorter steps |

The decision to draw the funnel down to the ground changed these tests, and no limit: the outline, the radius on the GPU, the width of the rope and the places of the detail use `drawnRadius`; "has the radius that follows from the pressure" runs without the stretch against `funnelRadius` and with it against `drawnRadius`; "is at the ground when vm > sqrt(g base / 1.702)" runs without it. New: the foot is at least 0.24 `rm` wide from 44 m/s on, a funnel of up to 35 m/s ends above 0.3 of the base, the way down takes 8 to 60 s with less than 5 m in 0.1 s, the tip stays at the ground until the last 30% of the rope and then only rises, by less than 15 m in 0.1 s. New for the detail: several sizes, longer along the wind, not wound up after half an hour, no jump. The numbers in this table are those of the first version of 2.6; all these checks pass with the new look.

The check of the rays through the funnel was added after the fault was seen in a picture. Its first limit, 10% of the light, was wrong for a rope: 24 to 30 m of cloud let 10 to 16% pass. It now uses the opacity of the line above it.

`rm` = 7.5 m, the thinnest rope of task 1.4a, was added to the test before the first run. It found a stretch of 40 m that let 80% of the light pass from 6 km in one direction: far from the axis the detail of the wall cloud could move the surface away, and the ray stepped over the rope. Now the way to the surface without the detail limits the step too.

**In motion,** before the new look. In six pictures 0.5 s apart from 1.5 km the detail on the near side moves by 18 to 23 pixels to the right each time, about 58 to 74 m/s, with `vm` = 61 m/s. In 3 of 15 places the comparison found the opposite direction, with a weak match. Nobody has watched it on a screen yet.

**Cost of the new look: not settled.** Other work used the GPU all the time, so the numbers scatter by more than 1 ms. In turns with the same version without a tornado, 1920×1080, WebGPU, seed 1 at 1230 s, medians of the differences in several runs: 3.1 to 4.0 ms at 500 m, 1.8 to 4.4 ms at 1.5 km, 1.0 ms at 3 km. So the goal of 2 ms is probably missed at 500 m and 1.5 km. In one run the ray with a single step cost as much as the whole ray (4.1 and 4.4 ms at 1.5 km), so most of it may lie outside of its steps. The optimization is in task 2.15 below; WebGL 2 was not measured again.

**Measured before the new look,** on an Apple M4 Max in headless Chromium, 1920×1080, seed 1 at 1230 s, against the version with rain and without the tornado, in turn, 21 pairs of 30 frames drawn in a row. "Added" is the median of the differences, "whole frame" the median with everything in it: sky, field, cloud, rain, tornado.

| View | Added, WebGPU | Whole frame, WebGPU | Added, WebGL 2 | Whole frame, WebGL 2 |
| --- | --- | --- | --- | --- |
| 500 m from the tornado | 0.0 ms | 7.7 ms | 0.1 ms | 8.2 ms |
| 1.5 km | 0.8 ms | 8.2 ms | 0.5 ms | 9.4 ms |
| 3 km | 0.5 ms | 8.4 ms | 0.2 ms | 9.3 ms |
| 6 km | 0.4 ms | 8.2 ms | 0.6 ms | 9.9 ms |
| 15 km | 0.4 ms | 7.6 ms | 0.4 ms | 9.0 ms |
| 6 km, looking away | 0.1 ms | 5.4 ms | 0.2 ms | 6.5 ms |
| From above, 14 km up | 0.0 ms | 6.4 ms | 0.3 ms | 7.7 ms |
| No tornado, 300 s, 15 pairs: 3 km, looking away, from above | -0.1 to 0.1 ms | 4.6 to 7.8 ms | 0.0 to 0.2 ms | 4.9 to 8.4 ms |

Close by, the cloud and the rain behind the funnel are not followed, which saves about as much as the funnel costs. The goal of 2 ms is met here. Two equal versions differ by up to 0.15 ms, and other work ran on the machine at the same time.

**Seen in the rain, before the new look,** seed 1 at the strongest moment, 18:30, `vm` = 61 m/s. The number is the largest difference to the same picture without the tornado, steps of 255, over blocks of 8×8 pixels. Whether it stands out was judged by looking at the pictures.

| From | 1.5 and 3 km | 6 km | 15 km |
| --- | --- | --- | --- |
| Southeast | Clear, 73 and 59: brighter and bluer than the rain | Pale funnel, 23; the dust can hardly be told from the rain | 20, only a slightly brighter spot |
| East | not taken | Clear, 64 | Small, 37, the dust is what one sees |
| Northeast | Clear at 3 km, 96 | Clear, 67 | not taken |
| North | not taken | Clear, 60, before a bright gap | not taken |
| Northwest | Clear at 3 km, 84, before a bright gap | Clear, 63 | not taken |
| West | not taken | Only a shadow, 8 | not taken |
| Southwest | Clear at 3 km, 97 | Not seen, 2: heavy rain at the camera | not taken |
| South | not taken | Not seen, 2: heavy rain at the camera | Not seen, 5 |

At touchdown (1110 s) the short funnel is seen from 1.5 and 3 km, and the dust from 1.5 km as a faint low strip. These pictures and those of the rope stage were taken before task 1.4a.

**Compared with photos, before the new look,** on Wikimedia Commons, which were only looked at:

- [Elie, 2007](https://commons.wikimedia.org/wiki/File:F5_tornado_Elie_Manitoba_2007.jpg): also a funnel brighter than the cloud behind it over a low, wide patch of dust. The real one is much slimmer, ragged at the top, and its dust is thinner and lets the bright sky through.
- [Dimmitt, 1995](https://commons.wikimedia.org/wiki/File:Dimmitt_Tornado1_-_NOAA.jpg): against the light the funnel and the dust are one black shape, and dust climbs along the whole funnel. Ours keeps a bright funnel over dark dust, and its dust stays low.
- [LaGrange](https://commons.wikimedia.org/wiki/File:Rope_tornado_in_LaGrange,_Wyoming.jpg) and [Yuma](https://commons.wikimedia.org/wiki/File:Rope_Tornado_near_Yuma,_Colorado.jpg): ropes are long, thin and curved. Ours were short cones before task 1.4a. The new ones were seen in 8 pictures from 1.5 and 3 km and are long and thin and bend in a bow or an S. They were not compared with the photos again: that belongs to the pictures after the merge with the new look of the funnel.

### 2.17 Waves over the wheat

Files: `src/render/field-waves.ts`, `src/render/field-light.ts`, `src/render/grass.ts`; values in `waves`, `canopy`, `ripeness` and `grass.ears` of `src/config/field.ts`. Only the picture changes: the wind of the simulation and its gusts stay.

```ts
const waves = new WaveMap(anchor, wind, seconds)    // seconds of the storm, so `pause` stops the waves
waves.update(camera); waves.render(renderer)        // once per frame, after the wind map
waves.over(offset, blowing, share, footprint)       // { wind that the crop feels, wave -1..1, together 0..1 } in a shader
```

**What was measured.** `h` is the height of the crop, 0.9 m here (0.8 m until task 2.28; the lengths and sizes below were tuned with that). Read: the text of the papers, except where it says otherwise.

| | Measured | Here |
| --- | --- | --- |
| Swing of a stalk of winter wheat with ears | 0.92 to 0.95 Hz [1], at any wind the frequency of the waves [2] | 0.95 Hz |
| Speed of the waves | about the wind just above the crop [2]; eddies 1.8 times that at its top [3] | 1.5 times on average [TUNE] |
| Length | 1 to 4 `h`, longer with more wind [2]; distance of the eddies 3 to 5 `h` [4] | speed / 0.95 Hz, 1.5 to 4.5 m, a single packet up to 45% longer or shorter [TUNE] |
| Size of an eddy, to each side | 2.5 `h` along the wind, 1.1 `h` across [3] | half as strong at 1.4 to 2.7 m along and 1.1 to 3.2 m across [TUNE] |
| Beginning | ears swing from 1.6 m/s at the top of the crop [5] | from 0.8, full at 2.3 m/s [TUNE] |
| Over 20 m/s at 10 m | nothing found | from 4.5 to 9 m/s at the top of the crop the waves fall to 15% and the wheat stays down [TUNE] |

[1] Baker et al. (2014). [2] [Py, de Langre, Moulia (2006)](https://yakari.polytechnique.fr/Django-pub/documents/py2006rp-1pp.pdf); their own field in France swung at 2.5 Hz. [3] [Finnigan, Shaw, Patton (2009)](https://www2.mmm.ucar.edu/people/patton/documents/finnigan_shaw_patton.JFM.2009.pdf). [4] Raupach (1996), cited in [2]. [5] [Maitani (1979)](https://doi.org/10.1007/BF02220406), known from a summary.

**Wind at the top of the crop.** The wind map holds the wind 1 m above bare ground, 0.57 of that at 10 m. A logarithmic profile with 0.7 `h` for the displacement and 0.1 `h` for the roughness gives 0.23 of the wind at 10 m at the top of the wheat, so 0.4 of the map. For the same reason `?wind=5.7` stands for 10 m/s at 10 m.

**Packets.** The waves are a sum of short packets. Each cell of a lattice of 7 m bears two after another, at a random place. A packet runs with the wind of its birthplace for 5 s, grows and fades. Its waves are counted from its own middle, so that exactly one passes over a stalk in every period. A phase calculated from the place in the world and a wind that changes would tear and wind itself up, more and more with the distance from the origin and with time. The strength follows the wind where the packet is now, so the waves ride in the gusts, and a slow noise makes them come in bursts of 32 m and 9 s.

**No ripples in sand.** In the first draft about five packets of one size, nearly one length and similar strength lay over every place. They joined into long parallel crests, and only 41% of the field was calm (less than a fifth of the full strength). Now size, length, turn and strength are drawn for each packet, and few are strong. About half of the field is calm. From a camera 3 to 10 m high on, when hundreds of waves are in sight, only strong ones show.

**Map.** The packets are drawn from above as squares into a texture of 512×512 cells of 0.5 m around the camera, once per frame. The blades and the ground read it once each. Both read it where the look meets the top of the crop, so near and far fit together. A wave smaller than a pixel fades out by itself, and all end 77 to 122 m from the camera. The gusts of the wind go on to the horizon.

**Light.** The bend alone changes the brightness too little, so a crest is up to 32% brighter, more toward the sun, and more on single blades close by [TUNE]. A trough gets darker by a curve that never reaches black, takes at most half of the wind away, and every blade follows it by up to 60% more or less. Otherwise one trough near the camera was a round dark spot.

**Ears.** Six of ten blades are stalks with an ear, the others leaves up to 80% of the height. A low sun shines on the ears and through them, strongest toward the viewer who looks at it.

**Ripeness.** `ripeness`: 40% of the wheat fields are green, 45% green-gold, 15% nearly golden, each field in one color, drawn from the seed of the land. In the week to 26 May 2024 96 to 99% of the wheat in the three central districts of Kansas was headed, 47 to 73% coloring, and 2% of that of the state mature ([USDA](https://data.nass.usda.gov/Statistics_by_State/Kansas/Publications/Crop_Progress_and_Condition/2024/KS-weekly0528.pdf), see `docs/KANSAS_REFERENCE.md`). The division of the coloring fields and the colors are [TUNE]. `groundAlbedo` of the sky, the mean color of the ground, follows.

**Other crops:** alfalfa takes part with 0.6 and pasture with 0.35 of the strength [TUNE]. They are not on the map now, see the next paragraph.

**Wheat everywhere, up to the waist, task 2.28.** The author's wish of 2026-12-26: every field is wheat until the map is made in stage 3. `land.onlyWheat` in `src/config/field.ts` does this, without circles of pivots and without pastures; with `false` the mixture of 2.5 is back. The borders of the fields, the paths along the section lines and the three stages of ripeness stay, and the fields that were wheat before look as they did. The wheat is 0.9 m high instead of 0.8, and single stalks differ by up to 35% as before. In the [trials of Kansas State University of 2019](https://www.ksre.k-state.edu/historicpublications/pubs/SRP1151.pdf) the varieties were 27 to 38 inches high at Beloit, 32 (0.81 m) on average, and 29 to 36 at Hutchinson, so 0.9 m is a tall one. `groundAlbedo` follows: the land is a quarter brighter in red and green, which brightens the sky a little from below. The wind and the danger do not change. The time of the whole frame stayed the same, see "The same after tasks 2.26 to 2.28".

**Checked:**

- `tests/waves.test.ts`, on the CPU: the length grows with the wind, a stalk swings within 15% of 0.95 Hz, the waves run 1 to 1.8 times as fast as the wind at the top of the crop, they are the same 60 km away after 2.5 hours in a wind that turns, begin with the wind and nearly end in a storm, and are short crests with calm field between. `tests/browser/grass.spec.ts`: the map on the GPU against the sum on the CPU, within 0.02. `tests/ground-map.test.ts`: the shares of the ripeness.
- Pictures by day and in low sun, from 1.9, 12 and 25 m and from 3.5 km, and frames of films near a tornado.

**Cost, not measured yet.** Counted: about 4400 squares in one pass per frame, each corner with two lookups of the wind of three texture reads, and one more texture read per blade corner and per pixel of the ground.

**Accepted** by the author on 2026-12-25 from the draft, with fields of different ripeness and on the condition that the ripples seen from above and the dark spot near the camera go.

**Not checked:** the look in motion on a screen after these changes, fast driving and flying, the GPU time, and other computers.

### 2.11 Wide tornadoes

`src/storm/phases.ts`, `src/storm/wind.ts`, `src/storm/cloud.ts`, `src/storm/funnel.ts`, `src/render/funnel-nodes.ts`

**Which width.** Three widths differ much. The model has `rm`, so `2 rm` is the distance between the strongest winds on both sides. The ring of dangerous wind is wider and depends on `vm` as well. The drawn funnel depends on the pressure and the height of the base. Only the first is what mobile radars measure.

[Wurman et al. (2021)](https://doi.org/10.1073/pnas.2021535118), 120 tornadoes of supercells on the Plains, below 500 m: this distance, when the wind is strongest, has a median of 449 m. 5% have more than 1268 m, and 10 to 15% more than 1 km (14 of 120, read off fig. 4, 12 of them at most 1.5 km). It hardly depends on the speed, R² = 0.016. Tornadoes of one day differ much, so the day does not play a role here. Damage surveys give far lower widths, a median below 100 m.

| `2 rm` at the strongest wind, day with STP 2.35 | Median | 75% | 90% | 95% | Highest | Over 1 km |
| --- | --- | --- | --- | --- | --- | --- |
| Before, 3390 tornadoes | 225 m | 340 m | 496 m | 612 m | 1000 m | 0% |
| Now, 8902 tornadoes | 255 m | 459 m | 1072 m | 1219 m | 1494 m | 12.5% |
| Measured | 449 m | | | 1268 m | 1958 m | 10 to 15% |

The median is still lower than the measured one. This was not part of the task.

**Seeds.** The stream `width` decides whether a tornado is wide and how wide. A tornado that is not wide has the same state as before at every step. Compared over 41.5 million steps: 858 tornadoes, 113 of them wide now, and in these only `rm` differs.

**What had to follow** [TUNE]:

- The wall cloud reaches at least 2.1 `rm` from the center, or its rim would cut the funnel off. Around a wide tornado it is level, because its tilt and lumps left a gap to the funnel.
- Between 300 and 500 m of `rm` the funnel becomes a wedge (`funnel.wedge`), a calm and mostly dark body in the tone of the wall cloud. The example is the photo of [Binger, Oklahoma, 1981](https://www.spc.noaa.gov/faq/tornado/binger.htm) (NSSL): dark from side to side, and at the ground about three quarters as wide as at the cloud.
  - **Shape.** By its pressure it had a radius of 0.24 to 0.67 `rm` at the ground and 1.6 `rm` below the cloud, which was a bowl. The stretch of 2.6 now gives it 1.1 `rm` at the ground. There is no flare: at the base it is 0.2 narrower than the pressure tells. Seed 383: 1.44 km at the ground, 2.1 km at 400 m. The slow waves of the outline are half as high.
  - **Light.** `funnel.key`, the painted light from the side, keeps 0.4 of its strength where the storm hides the sun. On a body this wide that made white and orange patches under a dark cloud. For a wedge this share is 0, and 0.05 for its dust, so it is light only where the sun reaches it, as with a low sun.
  - **Surface.** The small vortices of the wind do not change it, they were round lumps. The way to its surface is the known radius and no longer only that from the slope. With the slope alone the body was hollow behind the waves, which was seen as hard upright edges and a bright box.
- **Slabs, task 2.22.** With a low sun the tornado of seed 383 looked like a stack of slabs with a bright strip.
  - The strip was the light from the horizon. It was made for the rim, with a steep slope of 0.7, and ended with the light of the wall cloud, halfway down the funnel. Without this light the strip is gone; without the direct sun or the strip of sky it stays. Now its slope is 0.15, so that the top of the funnel is as light as the wall cloud beside it, and it ends slowly between 1.1 and 0.35 of the height of the bottom of the wall cloud (`wideRim`).
  - The upper slab was the flat top of the wall cloud, 300 m above the base. The wall cloud gets wider with the tornado, the clear slot did not know this and cut away the tower above it. Now the inner edge of the slot moves out by as much as the wall cloud is wider, and the outer edge stays, so the slot is narrower. For other tornadoes it is the same as before. When the outer edge moved too, the sky showed through holes in the thin tower behind the slot (seed 260).
- Dust that climbs around the vortex gets thinner with `rm` above about 250 m, and around a wedge only 0.3 of that is left, or it hid the whole funnel. The steps of the ray in the dust are at most 120 m. A tenth of the radius, 200 m here, showed the pattern of the random numbers as dots.
- The rim of a wide funnel gets the light that the wall cloud gets. The low sun no longer shines through its soft edge, and its shadow in the haze may be up to 800 m wide, before 400 m.
- The mesocyclone gives the tornado its rotation, see section 5. Without this the winds of both added up.

**Measured** on an Apple M4 Max in headless Chromium, WebGPU, 1920×1080, median of 4 or 7 rounds, GPU time shown for the cloud with the funnel, before this task and now. Seed 383 at 1360 s, narrower in the version before: 10.2 and 6.7 ms from 1.5 km, 8.1 and 9.3 ms from 3 km. Seed 260 at 1514 s from 3 km: 9.0 and 10.2 ms. Seed 1, not wide, from 3 km: 9.6 and 9.4 ms, which is the scatter of the readings. The times of the passes overlap, see section 2.5.

**Accepted** by the author on 2026-12-25 from pictures, with the dark dust around a wide tornado by day. Nobody has watched it in motion yet.

**What the next step needs.** Task 2.13 below made the small vortices inside a wide tornado uneven and short-lived in the wind. Their look is put off.

### 2.13 Small vortices of a wide tornado

`src/storm/wind.ts`, `src/render/wind-nodes.ts`; values in `subvortices` of `src/config/wind.ts`. Only the wind and the pressure have them.

Before, a tornado with `rm` over 250 m had 2 to 5 equal, permanent vortices, evenly spaced on its ring. The rules of the wind are now in section 5.

**What was measured:**

| | Measured | Here [TUNE] |
| --- | --- | --- |
| Life | El Reno 2013, 24 vortices: median 18 s, mean 16 s, a few over 1 min [1] | 10 to 20 s |
| At once | usually 2 to 5 [4], four at Quinter [2] | 2: 21%, 3: 58%, 4: 21% of the time, and mostly two of them strong |
| Distance from the axis | born at 641 m, died at 564 m (medians), with the strongest wind at about 800 m: 0.8 and 0.7 `rm`. Beyond it none lasted [1] | born at 0.7 to 1 `rm`, on average they die 0.1 `rm` closer |
| Way around the axis | median 55 m/s, 0.7 to 0.8 of the strongest mean wind of the tornado [1] | 0.7 of the air there |
| Distance between the strongest winds | 60 to 160 m in a circulation of 1.2 to 2 km, elsewhere 30 to 400 m [2]; 90 to 230 m [3] | 0.16 to 0.32 `rm`: 100 to 210 m for `rm` = 650 m |
| Own speed | half of the difference across it 0.5 to 0.9 of that of the tornado [2] | 0.4 to 0.7 `vm` |

[1] [Bluestein et al. (2018)](https://doi.org/10.1175/MWR-D-18-0073.1), [2] [Wurman and Kosiba (2013)](https://doi.org/10.1175/WAF-D-12-00127.1), [3] the extended abstract "Preliminary Results from the ROTATE-2013 Season" by J. Wurman, K. Kosiba, P. Robinson and T. Marshall, [4] [NOAA on the tornado of Altus](https://www.spc.noaa.gov/faq/tornado/altus.htm). These four were read. The article of Wurman et al. (2014) on El Reno was not read. Wurman (2002) on Mulhall is known only from a summary: they last at least 30 s there.

**Danger.** Day with STP 2.35, seeds 0 to 599, 133 tornadoes with `rm` over 250 m, 10,451 moments, at 10 m, without gusts:

| 10% / 50% / 90% / 99% / highest | Before | Now |
| --- | --- | --- |
| Strongest wind, m/s | 67 / 98 / 133 / 167 / 181 | 62 / 91 / 127 / 162 / 199 |
| Farthest place with 33 m/s, m | 1426 / 3327 / 4298 / 4694 / 5000 | 918 / 2770 / 3897 / 4304 / 4500 |
| Farthest place with 50 m/s, m | 417 / 1035 / 1859 / 2697 / 3118 | 373 / 778 / 1406 / 2060 / 2319 |

So the strong wind reaches less far, in the median 0.86 of the distance for 33 m/s and 0.79 for 50 m/s. This is only the end of the known simplification that the vortices added to the rotation: with the tornado alone the distances are the same as now. The strongest wind is 7% lower in the median, and the rare highest values are higher, because single vortices are stronger. Tornadoes with `rm` up to 250 m have the same wind as before.

**The picture does not show them.** Dark columns of dust and cloud that wind around the body were tried. The author put this look off on 2026-12-25: from close by they looked like foreign blots. The draft is on the branch `draft/small-vortices-look`. What was learned:

- From 2 to 3 km narrow, leaning columns were readable. From 1.5 km they filled much of the picture and became black patches without a form, so a column needs less contrast and streaks along its length there. High dust hides the foot of many.
- A column does not need steps of the ray: how much of it the ray meets follows from its shortest distance to the middle. No difference in GPU time to the version without columns was measured.

The surface of the funnel follows the tornado alone. Before, for `rm` between 250 and 500 m, the permanent vortices were dents in it with dark spots; these are gone. The ray no longer goes through a list of vortices.

**Checked:**

- `tests/wind.test.ts`: number, life, unevenness, no jumps, the same after a jump in time, the rotation far away, the axis. A small vortex passes a place within a second, so for `rm` over 240 m the test of whole runs now compares moments 0.01 s apart with the same tolerance. `tests/browser/storm-nodes.spec.ts` compares the CPU and the GPU as before. `tests/funnel.test.ts`: the surface does not follow them.
- Pictures from 3 km against the version before. Seeds 383, 260 and 13 (`rm` 470 m): the cloud, the funnel and the dust are the same but for single pixels. The grass bends otherwise, because it follows the wind. Seeds 115 and 320 (`rm` 350 m): the dents are gone, the light side is smooth. Seeds 1 and 8: no more difference than between two pictures of the same version.
- GPU time shown for the cloud with the funnel, 1920×1080, Apple M4 Max, median of 5 alternating rounds, before and now, from 3 km: seed 383 9.8 and 9.8 ms, seed 1 9.5 and 9.5 ms. Single rounds differ by up to 1 ms. Task 2.15 made it shorter.

### 2.15 The speed near a tornado

The look was accepted before, so nothing here may be seen. The values are in `src/config/cloud-drawing.ts` and `src/config/funnel.ts`.

**Measured** on an Apple M4 Max in headless Chromium, WebGPU, 1920×1080, by day unless noted. Two ways:

- **Alone:** the passes of the cloud drawn 8 times in a row on a page that does nothing else, the versions in turn, median of 11 rounds. Half of the rounds are within 0.2 ms of it where nothing else used the GPU.
- **Panel:** the GPU time of the debug panel, median of 7 rounds in two runs, 4 for the whole storm. It contains waiting for other passes and is up to 2.4 ms longer. Single rounds differ by 1 to 2 ms, a few by 3 to 5 ms, because other work used the GPU. In 4 of the 7 rounds the version now lacked its last change, whose effect is below the scatter.

| View | Alone, before | Alone, now | Panel, before | Panel, now |
| --- | --- | --- | --- | --- |
| Seed 1, 1230 s, 3 km | 9.2 ms | 6.3 ms | 9.8 ms | 7.4 ms |
| Seed 1, 1.5 km, two runs | 9.9 and 10.9 ms | 8.0 and 8.2 ms | 10.3 ms | 8.5 ms |
| Seed 383, 1360 s, 3 km | 8.8 ms | 6.2 ms | 9.4 ms | 7.5 ms |
| The same at 20:10 | 10.5 ms | 7.1 ms | 11.0 ms | 7.6 ms |
| Seed 260, 1514 s, 3 km | 9.9 ms | 6.7 ms | 10.4 ms | 7.4 ms |
| Whole storm from 14 km east, 21 km south | 5.0 ms | 4.3 ms | 7.4 ms | 5.8 ms |

So by day from 3 km the passes alone keep the limit of 7 ms, at dusk they are at it, and by the panel it is missed by about 0.5 ms. From 1.5 km it is not kept in either way. The goal of 5 ms is not reached near a tornado.

**With the new sky and the waves of the wheat,** row `cloud` of the panel, 1920×1080, 15:00, median of 3 rounds each, before → now: seed 1 from 3 km 10.0 → 7.2 ms, seed 383 from 3 km 9.4 → 6.8 ms, the storm with cumulus and cirrus from 22 km east, 20 km south 6.2 → 6.2 ms. The waves changed the time of the grass by about 0.1 ms. On 2026-12-26 at a Retina size, 3456×1944, with one ray for 4×4 pixels, median of 3 rounds, `cloud` / `grass and crops` / `ground and roads`: seed 1 from 3 km 7.5 / 1.0 / 1.6 ms, the storm from 22 km east, 20 km south 6.6 / 1.1 / 1.1 ms, wheat at eye level at 15:00 from 11 km east, 7 km south 5.8 / 1.4 / 1.8 ms.

**Where the time went,** ms alone, before, from 3 km, seed 1 and seed 383. The rays of the storm cloud took most of it, not the funnel, but the funnel took more than the older tables say.

| Part | Seed 1 | Seed 383 |
| --- | --- | --- |
| Grid of the light | 0.7 | 0.7 |
| Pass of the funnel, nearly all in its steps | 1.8 | 2.5 |
| of it the detail / that of the wall cloud / the light / the dust | 0.9 / 0.6 / 0.6 / 0.2 | 1.0 / 0.7 / 0.5 / 0.4 |
| Rays of the cloud | 6.8 | 5.5 |
| of it the detail of the surface | about 3 | 1.7 |
| of it all of the light in the cloud | about 3 | 1.9 |
| of that the normal / the light from the horizon / the way to the sun | 0.8 / 0.7 / 0.1 | 0.6 / 0.5 / 0 |
| of it the vapor / the rain between / the haze in the shadow | 0.8 / 0.6 / 0.3 | 0.8 / 0.5 / 0.2 |
| Joining the frames | 0.15 | 0.15 |

The parts are what the time falls by without them, so they overlap and do not add up. At dusk the way to the sun takes 1.6 ms, because the low sun shines under the base. A ray has 28 steps on average, 18 of them with detail. The 15% of the rays that graze the far base take about 100 steps each and have 40% of all steps.

**What was changed,** with what each saved alone, seed 1 and seed 383 at dusk from 3 km, seed 1 from 1.5 km. One run of 9 rounds. At dusk other work was running, and the steps between its numbers are uncertain by 0.5 ms and more.

| Change | 3 km | Dusk | 1.5 km |
| --- | --- | --- | --- |
| The noise and its slopes are in one texture | 0.35 | see above | 0.55 |
| A twentieth of the grid in a frame instead of a tenth; one read of it, not two, for a place inside the box, where all cloud and rain is | 0.3 | | 0.5 |
| On the underside the way to the sun is read up to an optical thickness of 20 | 0 | 0.7, another run | 0 |
| Beyond 2 to 4 km the shortest steps grow after 30 steps instead of 70, not in the anvil | 1.4 | | 0.6 |
| The vapor after the steps | 0.3 | | 0.2 |
| The rays of the funnel skip the wall cloud where only the cloud itself is drawn, `rimReach`, and take steps twice as long where the dust has ended | 0.2 | | 0.1 |
| One read of the grid in the funnel, and in the haze where the place is inside the box | 0 | 0 | 0.15 |

**The pictures** are the same by eye. The largest difference in a channel is 5 to 23 of 255, the mean 0.004 to 0.13, and the mean over a block of 16×16 pixels differs by at most 4.2, at the outline of the wide funnel at dusk. In motion 12 frames in a row were compared at the same moments of the storm, with a camera that drives at 30 m/s in 6 views and also turns by 30° per second in 2: the change from frame to frame and its unevenness are the same within 2%.

**Tried without gain or not good enough:**

- No gain above the scatter: slopes of the noise only where they are needed, the small sizes of the lumps only where they can matter, the last light of a ray used again for 60 to 200 m, a block of `shapeAt` skipped far below the anvil, longer steps behind most of the cloud, an end of the ray at 2 or 4% of the light, a fortieth of the grid in a frame.
- Seen in the picture: the steps growing after 30 or 40 steps at every distance dissolve dark scraps close by into dots, and in the anvil its rim gets grainy. An optical thickness of 5 instead of 20 on the underside draws a faint edge at dusk.

**Would save more, but can be seen,** and is not done: steps of the funnel of up to 18 m instead of 12 and twice as long in the wall cloud save 0.4 ms from 3 km and 1.0 ms from 1.5 km, and draw thin streaks on the underside of the wall cloud. Without the two smallest sizes of lumps it is 0.9 and 1.0 ms, and the cloud is smoother. Both together save 1.2 and 2.1 ms.

### 2.7 Rain, hail and lightning

Files: `src/storm/lightning.ts`, `src/storm/rain-optics.ts`, `src/config/{lightning,rain}.ts`, `src/render/{rain-nodes,near-rain,lightning,lightning-channels,flash-guard,weather}.ts`. The curtains and the light of the flashes are in the rays of `Cloud`, the near rain and the channels are in the pass `rain and particles`. `cloud=0` leaves out all of it.

```ts
const lightning = createLightning(run);         // run: StormRun; without three.js
lightning.flashesBetween(from, to)              // Flash[] that begin in [from, to), s of the storm. For thunder
lightning.rateAt(time)                          // flashes per minute
// Flash: { slot, time, kind: 'inCloud' | 'cloudToCloud' | 'toGround', start, end, strokes: { delay, strength }[], strength }
//        start and end are [east, north, up] in m like `StormState.pos`; the end of a flash to the ground is on the ground
channelPaths(seed, flash)                       // its lines: points, brightness at each, and the line and point where a branch begins
channelOf(seed, flash)                          // the same as straight pieces, for thunder from the whole length
lightOf(flash, age)                             // how bright it is `age` s after its beginning
rainExtinction(rain, hail)                      // 1/m, from mm/h and mm
storm.rainAround(place)                         // precipAt in a shader, for a place around the mesocyclone
new Cloud(sky, { storm, lightning })            // without the second argument the cloud is drawn alone
```

**Extinction.** Drops and stones are much larger than the wavelength and take away twice the light that falls on them, σ = 2 · π/4 · ∫ D² N(D) dD.

- Rain: N(D) = 8000 e^(−4.1 R^−0.21 D), J. Marshall and W. Palmer (1948), textbook values. So σ = 3.65·10⁻⁴ R^0.63 1/m with R in mm/h: 1.6·10⁻³ at 10 mm/h, 6.6·10⁻³ at 100. The visibility 3.912/σ = 10.7 R^−0.63 km is close to 11.6 R^−0.63 from a thesis (Albany, 1973, known from a summary). Below 1 mm/h σ falls in proportion to R [TUNE].
- Hail: the distribution behind the reflectivity in section 5, from 5 mm up. It hides little: 1.4·10⁻⁴ 1/m at 10 to 20 mm.

**Curtains.** After the loop of the cloud each ray goes through the box around all wet cells in up to 80 steps (40 before 2.20, 60 before 2.32) with an optical thickness of about 0.45 each. Rain before the cloud covers it, rain behind it is seen through what the cloud lets pass. Its light is that of the cloud: `cloud.light.sample`, the phase functions, and a share of the light of the sky and the ground. The shafts are noise that moves down at 8 m/s, is stretched 9 times along the fall and leans with the wind at 900 m and the rotation of the mesocyclone. They change the rain by a factor that is 1 in the mean of what the eye sees, see `balance`. The radar does not have them. When it rains hard at the camera, the rays of the cloud end where the rain hides everything.

**Near the camera.** In dense rain the first 100 m are four transparent layers with their own depths, so that blades of grass and later objects fade in the right order. Up to 14,000 streaks and 2600 stones fall in a box around the camera, with the wind there and the fall speeds of section 5. One streak stands for many drops. A stone is a ball whose surface goes in and out by up to a quarter of its radius, turns 0.7 to 3 times a second and is smeared along its way by at most 0.2 of its diameter [TUNE]. After a jump in time they begin anew, so a paused picture is always the same.

**Lightning.** Time is divided into slots of 0.5 s. For each slot the seed alone decides, from the stream `lightning` (7), so a jump changes nothing.

- Rate: 5·10⁻⁶ w^4.54 flashes per minute, C. Price and D. Rind (1992) for storms over land, as quoted in https://arxiv.org/pdf/2305.10064. w is half of the highest updraft √(2 CAPE), times the strength of the mesocyclone's phase [TUNE]. With a mature mesocyclone that is 6 per minute at `qv0` 12 g/kg, 29 at 14 (the start day) and 85 at 16, at most 90 [TUNE]. The hodograph does not change it. Around 100 per minute have been observed in severe storms.
- 20% go to the ground, 20% run from cloud to cloud, the rest stay inside [TUNE]. Flashes to the ground have 4 strokes in the mean, 3 to 5 is typical: V. Rakov and M. Uman (2003), quoted in https://link.springer.com/article/10.1007/s00703-019-00702-8. 60 ms between them is known from memory only.
- The light in the cloud spreads like heat, P · 3σ(1−g) / (4πr), and fades over 3.5 km [TUNE]. Below the base it falls with 1/r². The power is about 100 times that of a real flash in a picture of 1/60 s, or nothing would be seen by day [TUNE].
- The light in the cloud goes on into the rain and the snow (`lightningDrawing.inRain`, 2026-12-28). Before, a drop got it as from a point in the open air, 0.12 of it over r²: 2 to 5 km from the flash that is 0.4 to 0.6% of what the cloud gets there. So the rain hung dark and with a sharp upper edge before the glowing tower, and the picture was the same without this light. Now it spreads there as in the cloud, but with 3.8 km instead of 2 km for the least distance and 0.6 of the strength, `strength` [TUNE]: 0.31 of the light of the cloud 3 km from the flash, and never more than 0.19 of the light right at it, less than the third for which the limits below were checked. With all of the strength the shafts of the rain and the edge of the cloud at the tornado were washed out. Below 6 km its share sinks, to 0.4 at 1.5 km and less, because the glowing cloud fills less of the sky of a drop there [TUNE].
- Accepted in motion on 2026-12-28: before a flash behind it a dense strand sends out less of this light and a gap more, at most 0.6 of it, and the mean stays (`lightningDrawing.strands` [TUNE]). The rays do most of it without that, because rain hides the glowing tower behind it: from the west at 21:00 the thin quarter of the columns is 1.09, 1.17 and 1.20 times as light as the dense one (very top, middle, over the shelf), with this 1.12, 1.23 and 1.20; as footage 1.08, 1.16 and 1.18, and 1.11, 1.21 and 1.18. Below 3.8 km and beside or before the flash nothing changes. Dense strands should be lighter there, and thin rain does that by itself; thick rain shows no strands, and a share for it changed the picture by at most 2 of 255. The density comes from the same reads of the noise as the extinction.

**Channels** (2.7a). A line between two points is halved again and again, and each middle moves sideways by up to 17% of the piece, the same at every size. Pieces are up to 16 m long below 2 km and 60 m above. The brightness changes along a line between 0.45 and 1.25. A flash to the ground has 12 branches with 4 twigs each, others have 7 to 14; they begin with 5 to 35% of the light of the line they leave and fade out toward the tip. All of these are [TUNE]. A flash has fewer than 2500 pieces.

- *On the screen* a line is 1.5 pixels to each side (at 1080 rows), or 2.6 m wide where that is more. Its brightness is 6 times what the exposure shows as white, by day and at night, because a real channel is far beyond both. Every point of the line gives the light (1 − r²/R²)² around it, and a quad for each piece gets the integral of this over the piece. So pieces that meet add up without gaps or bright joints, however short they are. The glare is the same with R = 8 and 26 pixels, only for strong lines.
- *Behind the cloud.* All points are in a texture of 128×64. A first pass goes from each point to the camera through cloud and rain in 24 steps. A second one takes the mean over 160 m along the line, so that it fades into the cloud, and goes back from a branch to the main channel: a branch is drawn as far as its way from there can be seen, and a part of the main channel only if about 200 m or more of 500 m are visible. Rain first has to hide 80 times the white before a line gets paler. The two tables are drawn when a flash begins and when the camera has moved 5 m, not in every frame: the corners of the whole scene wait for a pass that one of them reads, and that cost 1 ms.
- The flashes, their times, places and strokes are those of 2.7, compared for seeds 1 and 2 over an hour.

**The horizon in rain** (2.7a). There was a bright line along it, with three causes in `Cloud`:

1. A pixel just above the horizon also took rays from below it. Those end at the ground after a short way, meet little rain, and let the bright sky through. Now a pixel takes the rays of its own side. One that is partly sky counts as sky.
2. From row to row below the horizon the distance of the ground changes by a factor of 2 and more, so the ray of the next row had met too much or too little rain and air: a bright row and a black one. Now a ray is changed to the distance of the pixel, its transmittance T to T^(ratio of the distances) and its light in the same proportion. Only for 16 rows and cameras below 500 m [TUNE]. These rows have a loop of their own, because the questions cost about 0.3 ms when every pixel asked them.
3. The ground in a pixel at the horizon was in front of the rain. Now the layer of the cloud is placed before the nearest ground in that pixel.

Checked with 120 frames of a camera that drives 25 m/s and turns 10° a second. Share of the columns in which one of the seven rows at the horizon is more than 10 of 255 levels brighter than both the sky and the ground 12 rows away:

| View | Before | Now, WebGPU | Now, WebGL 2 |
| --- | --- | --- | --- |
| Rain and a tornado at 3 km | 100% | 7.7% | 7.7% |
| Hail | 61% | 1.8% | 2.0% |
| Northeast of the tornado | 93% | 5.4% | 5.4% |
| The same place without a tornado, storm at 900 s | 83% | 6.2% | 6.2% |

What the rest is was not looked into for each column. Drops, stones and lightning cross these rows too. Single pixels of the row at the horizon are darker than their neighbors.

The third replaces the special case for the dust in 2.6. A solid object more than about 2 km away (for a camera at 2 m) has one row at the horizon behind the rain.

**Flashes and epilepsy.** WCAG 2.3.1 allows three general flashes in any second; one is a pair of opposite changes of the relative luminance by 10% of white or more each, the darker one below 0.80. The game counts in the same way, a decision of the author of 2026-12-28: between two strokes one of the two sides may be more than 10%, as long as the other one is less. (1) A slot has at most one flash and it begins in the first 0.15 s of it, so two are at least 0.35 s apart and no second has more than three. (2) Strokes change only the thin channel by much. The light on the cloud, the rain and the ground sinks by at most 30% between them, and it is limited by the exposure (`glowLimit`). (3) `FlashGuard` lets at most three new flashes through in a second of real time, also when the storm runs faster or jumps. Checked with frames of 1/60 s in 64×36 cells from 4 places at 18:30, 20:30 and 21:18: no cell had more than 3 a second because of lightning. By day one or two of the 2304 cells at the sunlit edge of the cloud had 11 to 15 small changes, and exactly the same without this task. Repeated in 2.4c with the new contrast, see there. Repeated in 2.7a with a tornado in view: 5 places 1.5 to 9 km from it, 18:30, 20:30, 20:45 and 21:12, 20 s each from 1244 s of the storm. The most in any cell was 3 a second, and no cell had more. Repeated on 2026-12-28 with the light of the flashes in the rain at 0.6 of its strength, with and without the difference between the strands, clean and as footage with `footage.flashes` of day and night, against the same build without this light: 10 places, 12 s each, 64×40 cells, 720 frames of 1/60 s. No cell had 3 or more a second, and at most 0.2% had 2. At the tornado, recorded from before its brightest flash on, the cells with one were 13.7 instead of 12.3% of the picture at 20:45 and 20.5 instead of 19.5% at 18:00, as footage 4.6 instead of 4.3% and 16.8 instead of 16.3%. A recording that begins within a flash shows less, by chance. Repeated on 2026-12-28 from near, with the usual look: all 5814 flashes of an hour of the seeds 1, 42 and 9 were searched by calculation for the deepest dips between two strokes, for the most strokes and for flashes close together. The strongest were followed in 566 views from 1.5 and 3 km, mostly at 20:30, some from 14:00 to 21:00, frame by frame in 1/60 s, in 32×18 cells above the horizon. No cell had more than 2 a second. Between two strokes the smaller side of a dip was at most 0.090 in the light on the cloud and the rain, and 0.103 in the bright line itself, on 0.2% of the picture, so there one strike counts as two flashes. In still pictures, which are not mixed with the frames before, the light on the cloud came to 0.100. This is a check by calculation, not a certificate.

The exposure is computed on the CPU from the shape of the cloud, so it does not react to lightning. It does not know the rain either.

| Check, WebGPU and WebGL 2 | Limit, set before | Result on the M4 Max |
| --- | --- | --- |
| Light that passes along 4800 rays against a sum over the map of the radar every 25 m, mean difference | 0.03 | 0.004 |
| The same, 95th percentile | 0.1 | 0.033 |
| Thickness, mean difference for rays with 0.2 to 4 | 10% | 9.7% |
| Hidden where there is no rain along the ray, the largest value | 0.01 | 0.005 |
| Mean light that passes with the shafts against without them, rays with 0.2 to 4 | 0.05 | 0.040 |

The ends of the rays were changed from 1.5% to 0.5% of the light, and the contrast of the shafts was lowered, because the first versions failed the third and the fifth check. The limits were not changed.

**Measured** as in 2.4, 1920×1080, with one difference: the page that is opened first is always 0.4 to 0.8 ms faster than the same page opened second. So the first one was thrown away, and main and this task were measured in the order main, new, new, main, 24 blocks of 12 frames each. Median of the differences, ms, while another program used the GPU too:

| View | WebGPU | WebGL 2 |
| --- | --- | --- |
| 15 km southeast | +0.8 | +0.6 |
| The same during a flash | +1.3 | not measured |
| 40 km | +0.9 | +0.5 |
| Below the base | +1.0 | +1.2 |
| The hook, 10 km | +1.1 | not measured |
| In hail | +1.2 | not measured |
| In the core, 85 mm/h | −1.9 | −1.7 |

The goal of 1 ms is kept from afar and in the core and missed by up to 0.3 ms at the hook, in hail, below the base on WebGL 2 and during a flash. The noise is about ±0.3 ms.

**Measured after 2.7a** on the M4 Max at 1920×1080, while other programs used the GPU. Main before 2.7a was opened twice, so that the noise can be seen. The pages were opened anew 5 to 8 times, 40 blocks of 4 frames each in a random order. Mean difference to the first main and its standard error, ms:

| View | 2.7a | Main a second time |
| --- | --- | --- |
| Below the base, WebGPU | −0.10 ± 0.16 | 0.00 ± 0.13 |
| In hail, WebGPU | +0.04 ± 0.25 | 0.00 ± 0.30 |
| Flash at 3 km, WebGPU | −0.03 ± 0.66 | +0.55 ± 0.54 |
| Flash at 1.3 km, WebGPU | −0.46 ± 0.27 | −0.66 ± 0.24 |
| Flash from cloud to cloud, WebGPU | +0.25 ± 0.28 | +0.51 ± 0.30 |
| Flash at 1.3 km, WebGL 2 | −0.01 ± 0.27 | −0.11 ± 0.20 |
| Below the base, WebGL 2 | +0.20 ± 0.31 | +0.31 ± 0.24 |

No difference can be seen, but the limit of 0.1 ms is smaller than the noise, so this does not prove that it is kept. The frame in which a flash begins was not measured on its own: it draws the two tables and computes the lines, about 0.3 ms on the CPU against 0.1 ms before.

**Compared with photographs** after 2.7a: [NOAA, wall cloud with lightning](https://commons.wikimedia.org/wiki/File:Wall_cloud_with_lightning_-_NOAA.jpg) and two others on Wikimedia Commons, of a strike and of a flash from cloud to cloud. In the photographs, which are exposed for long, the main channel is wider and brighter and has fewer branches. Some of our branches run nearly parallel, some bend upward, and a flash seen from its end is a knot of lines. In front of a sky that is already white, as at 20:30 near the sun, a channel cannot be seen.

### 2.20 Rain seen from the ground

Three faults of the curtains, seen in the pictures of 2.9. Values in `src/config/rain.ts`. The cause of each was proved by switching it off, with pictures that are otherwise the same to 1 of 255. The amounts of rain, the maps and the radar did not change.

**Vertical stripes** left of the wall cloud (picture 02, and `seed=101&storm=1040&time=16:30&camera=18041,4389,2,290,10`). The map has a value every 600 m and was linear between them, so its slope jumped at the edges of the cells. A ray that runs along such an edge adds up the same jump for kilometers, and a cell is 60 to 70 pixels wide there. Without the shafts, with four times as many steps and with an open sky everywhere the stripes stayed; with a smooth curve through the map they were gone. `storm.smoothRainAround` reads the map four times for a curve without such jumps, only for the curtains. `soft` = 0.7 [TUNE] is between a B-spline, which spreads the edge of the rain so much that the thickness differed from the map by 10.5% (limit 10%), and steps from value to value. `rainAround`, `precipAt` and the CPU stay linear.

**A woven pattern** in the same places came from the length of the steps. One place stood for up to 900 m, or 1/24 of a long way, and the shafts are 200 to 900 m wide, so neighboring rays found different amounts. Half the thickness in a step changed little, half the length removed it. Now a step has at most 450 m or 1/48, and a ray up to 60 steps [TUNE].

**Pale patches with ragged edges** (picture 01, and `seed=17&storm=2900&time=17:00&camera=34965,15429,2,298,16`). A ray ended where less than 1% of the light would pass, and that rest was dropped. The sky behind can be 20 times as bright as rain in the shadow of the storm, so 1% of it was up to 13 of 255 on the screen, and between two neighboring rays it was there or not. With no end at all the patches were gone. More steps changed nothing. Now a ray ends at 0.25% [TUNE].

**The rain of the hook was too bright where it is thick.** It is seen against the sun, so it was not clear whether that was wrong.

- *Extinction* is right. At 87 mm/h ours is 6.1 1/km. Measured relations give 4.4 (0.16 R^0.74, Shipley et al. 1974) and 4.5 to 5.6 (0.12 R^0.81 and 0.11 R^0.88 at two places in Mexico, for more than 10 mm/h), all as quoted in [a study of rain and visibility](https://scielo.org.mx/j/atm/a/PgTvDyPxczk3vbRSX37fkSq/?lang=en), read as a summary. The rain left of the wall cloud has an optical thickness of 6 to 29.
- *Brightness.* Single photons were followed through a curtain 3 km deep and 1.5 km high, asymmetry 0.88, ground with an albedo of 0.2 and a cloud base with 0.6 [both assumed], with the sun and the light that the game has behind the rain. The program is not in the repository. Rain with a thickness of 6 is 0.6 to 0.7 times as bright as the clear sky there, and the shader had 0.7 to 0.85. Thicker rain gets darker, because its light leaks to the ground and into the cloud, and the shader did not know this: `#behind` was weakened only by the rain at the place itself.
- *Photographs* in the [spotter guide of the NWS](https://www.weather.gov/spotterguide/supercell2) show both: bright light under the base left of a wall cloud, and a gray curtain. They do not say how much it rained, so they decide nothing.

Now `#behind` adds up the thickness of the map from 12 places over at most 18 km and is multiplied by 1 / (1 + (thickness / 15)^2.5), `openStrip.deep` [TUNE], a fit to the photons for a sun 7° to 45° high. Where the storm closes the sky behind, as in the core, this light stays as it was: there the shader was not brighter than the photons. Brightness, kcd/m², at some pixels:

| Picture, pixel | Thickness | Clear sky | Photons | Before | Now |
| --- | --- | --- | --- | --- | --- |
| 06, 400, 690 | 6 | 12 | 8.6 | 8.9 | 8.4 |
| 06, 1150, 690 | 6 | 20 | 12 | 17 | 15 |
| 01, 200, 700 | 15 | 15 | 3.9 | 5.3 | 3.0 |
| 04, 300, 700 | 18 | 11 | 2.1 | 5.6 | 3.6 |
| 06, 700, 690 | 19 | 21 | 4.2 | 15 | 9.9 |
| 01, 400, 700 | 20 | 18 | 3.2 | 5.0 | 1.7 |
| 08, 700, 680 | 26 | 15 | 1.5 | 9.0 | 4.9 |
| 06, 900, 690 | 29 | 26 | 2.6 | 11 | 6.9 |
| 08, 950, 680 | 10 | 57 | 9.0 | 41 | 31 |

The column "now" was read with `soft` = 1. So most values are closer but not equal, and picture 01 is now darker than the photons say. Near the azimuth of the sun, in pictures 06 and 08, thick rain is still 2 to 3 times too bright and looks like open sky on the screen, because the rain takes the color and the brightness of the sky right there, with the glow around the sun. This was left, because the light of the evening was agreed.

**Checked** on the M4 Max, WebGPU, headless Chromium. Rays against the map with the function of the browser test, called by hand: mean difference 0.003, 95th percentile 0.025, thickness 7.9%, hidden where it is dry 0.007, shafts 0.010; before 0.004, 0.033, 9.7%, 0.006 and 0.036. The passes of the cloud alone at 1920×1080, versions in turn, median of 11 differences:

| View | Before | Now | Difference | The old version a second time |
| --- | --- | --- | --- | --- |
| Seed 1, 1230 s, 3 km, 15:00 | 4.36 ms | 4.54 ms | +0.19 ms | -0.01 ms |
| The same from 1.5 km | 5.46 ms | 5.58 ms | +0.10 ms | +0.08 ms |
| Seed 383, 1360 s, 3 km, 20:10 | 5.32 ms | 5.54 ms | +0.08 ms | +0.04 ms |

In motion, at 30 m/s with a turn of 30° per second, two views of 8 frames: the unevenness from frame to frame is 9% less than before.

### 2.32 A tornado wrapped in rain

**What it is** [TUNE], accepted by the author on 2026-12-26. On some days the rain goes around the tornado in bands that hide it for a while from some sides. Files: `src/storm/rain-bands.ts`, `src/config/precipitation.ts` (`wrappedHook`, `wrappedWeakEcho`, `rainBands`), `src/render/{rain-nodes,cloud,lightning}.ts`.

- **Which days:** `isWrapped(seed)` in `src/game/run.ts` draws it, from 5% on the driest day to 50% on the moistest, a quarter over all. `?rain=wrapped` or `open` and a checkbox in the panel choose it by hand. An open day is calculated as before.
- **The map** gets a larger hook closer to the mesocyclone and a smaller dry zone. The radar and the rain at the vehicle show it.
- **The bands** are a factor on the rain, `exp(contrast * wave + balance)`, not a part of the map, whose cells of 600 m are too wide for them. `bandFactor` on the CPU and `withBands` in `storm-nodes.ts` are the same formula. They go around at 0.014 rad/s from 0.4 to 4 km from the mesocyclone. Most of the wave has one arm, so the gap between two bands is wide.
- **A thin curtain, not a wall.** In the first version the bands reached 5.5 km and hid the tornado completely, also for a viewer inside them. In [photographs](https://commons.wikimedia.org/wiki/File:Tornado_over_the_Kansas_plains_(Nssl0232_-_Flickr_-_NOAA_Photo_Library).jpg) of [Kansas](https://commons.wikimedia.org/wiki/File:2016-05-16_Tornado_north_of_Solomon,_Kansas.jpg) rain hangs from the base in slanting threads, gets lighter downward and has the color of the sky behind it, and the tornado is dark before it.
- **Glow of near rain.** The light of the open sky behind the rain began at 0.65 of the distance of the mesocyclone, because the storm hides that sky. Now this counts only for rays toward the storm, `openStrip.toStorm`.

How often the tornado is seen from 3.5 km, seed 1, from 1120 to 1700 s, by the extinction that is drawn. Clear: more than 0.7 of its contrast is left, hidden: less than 0.2.

| Seen from | Clear | Half | Hidden |
| --- | --- | --- | --- |
| Northeast | 73% | 27% | 0% |
| East | 97% | 3% | 0% |
| Southeast | 90% | 10% | 0% |
| South | 63% | 23% | 13% |
| Southwest | 43% | 33% | 23% |
| West | 40% | 60% | 0% |

**Flashes behind the tornado,** a wish of the author. Of the strikes to the ground 60% fall 1.2 to 3.5 km behind the tornado as seen from the side of the inflow, `flashPlaces.behindTornado`. The rain there shines, and the funnel is dark before it. Rain scatters this light forward with an asymmetry of 0.6, and only the part of the channel near the ground is made stronger. Seeds 1 and 17 have the same 667 and 694 flashes inside the cloud in 30 minutes as before, at the same times, and as many strikes.

**The horizon.** The author saw a dark strip there.

- *The share of direct sunlight in the haze,* which a shadow takes away, was one tuned number, 0.6 aside of the sun. `scatteredOnce` in `sky-model.ts` computes it from the tables of the sky at three heights: on the usual day with the sun at 14° it is 0.36 to 0.40 at the ground and 0.65 to 0.79 at 6 km.
- *The light from all sides.* The light grid knows the upper sky only. The air near the ground also gets the light of the ground and of the strip of sky at the horizon: summed over all directions 200 m above the ground 0.16 to 0.2 is left where the storm hides everything, `airLit`. Near the camera it is left out, so that the storm stays dark, which is a choice for the look.
- *One black row of pixels,* also before this task. A pixel at the horizon is partly ground, and it lost the light of the whole shaded sky. Now it loses the share of its air. A ray that ends at the ground is changed to the distance of its pixel with what the rain lets through, and not taken if it went five times as far or a fifth.
- *One white row.* The middle of a pixel can lie above the horizon while a corner of it is ground. There the ground was read endlessly far away. It is interpolated at the covered part of the pixel now (`centroid`).
- *A black line far away* was left in some views: the shadow of a small cloud on the field under the storm. And the field behind the rain was too sharp. Both are corrected in 2.34.

**Small clouds in the shadow of the anvil** were nearly black. Their share of the light of the sky went up from at least 0.25 to at least 0.55, `cumulusDrawing.beside`, because they see the open strip under the anvil. That made them too white, and 2.34 changed it again: `beside` is now the share of the light from the sides without the blue, and `inShadow` lowers the rest.

**Steps.** In the bands a step of a ray is at most 240 m, `bandStep`, and a ray has up to 80 steps.

**Measured** on an Apple M4 Max in Chromium without a screen, WebGPU, 1920×1080, whole frames of still views, two runs of each version:

| View | Before | Now |
| --- | --- | --- |
| Near a tornado on an open day, 15:00 | 5.65 to 5.73 ms | 5.77 to 5.78 ms |
| Wide tornado on an open day at dusk | 6.19 to 6.22 ms | 6.36 to 6.38 ms |
| Tornado wrapped in rain, 3.5 km away | 5.66 to 5.67 ms, open day | 6.14 to 6.17 ms |
| The same from the south, near the bands | 5.83 to 5.84 ms, open day | 6.73 to 6.75 ms |

The engine of Safari accepted all 14 pipelines that the page asked for, with its largest shader. The picture in Safari was not seen, because the screen was locked. Not measured: the RTX 3060 and other Macs.

### 2.33 An overcast day

**What it is** [TUNE], the look accepted by the author on 2026-12-26. Low cloud covers the sky around the storm. Files: `src/config/overcast.ts`, `src/render/{overcast,by-day,cloud,sky,exposure}.ts`.

- **Which days:** `isOvercast(seed)` in `src/game/run.ts` draws it, from 2% on the driest day to 28% on the moistest, an eighth over all. `?sky=overcast` or `open` and a checkbox in the panel choose it by hand. The storm, the wind and the rain are calculated as on any other day.
- **One cloud with the storm.** Near the storm the layer is part of the shape that the rays go through, joined to the base with a smooth union. Drawn one over the other they looked like two things. From 15 to 21 km it passes into a drawn layer, the background of the scene.
- **Away from the storm** gaps open from 13 to 27 km, and from 24 to 42 km the layer breaks up and ends. Behind it the sky is clear, the sun shines on the field, and there are the cumulus and cirrus of the day. Low above the horizon the gaps are closed, because there one sees the sides of the clouds.
- **The top of the storm over the edge of the layer** has rays of its own, from 11 to 14 km on, without the frames before.
- **Scraps at the torn edge** were nearly black under the anvil (29 of 255). The clear sky beside them and the field in the sun light them too, `scraps`.
- **Rain before the bright strip at the horizon.** Single photons followed through a curtain 3 km deep give a total brightness of 0.82, 0.68, 0.48, 0.26, 0.12 and 0.06 of the strip for an optical thickness of 0.25, 0.5, 1, 2, 4 and 8: even, without an edge, and never brighter than the strip. From far away the game follows this shape with about twice the light, near the storm with more, see `docs/SIMPLIFICATIONS.md`.

**Private memory.** The rays of a clear day filled 8140 of the 8192 bytes that WGSL allows, and Safari refuses more. Since 2.34 it is 8124. The overcast day has shaders of its own. `byDay(clear, any)` picks a formula while a shader is built, so nothing of the layer is in the shader of a clear day: it has the same formulas as before this task. A plain flag does not work, because three.js makes the nodes inside `If` and `Loop` later. `shader-limits.spec.ts` checks both days.

**Measured** on an Apple M4 Max in Chromium without a screen, WebGPU, 1920×1080, whole frames of still views, medians of 4 bursts of 12 frames:

| View | Clear day before | Clear day now | Overcast day |
| --- | --- | --- | --- |
| 3.5 km from the tornado | 5.62 ms | 5.73 ms | 5.93 ms |
| 25 km, under the edge of the layer | not measured | not measured | 5.73 ms |
| 45 km from the east | 3.67 ms | 3.68 ms | 4.11 ms |
| 44 km from the north | 4.19 ms | not measured | 4.89 ms |

On a way from 3.5 km outward in steps of 100 m no jump of the light was found where the layers pass into one another. Not measured: the RTX 3060, other Macs, and the speed in Safari.

### 2.34 Beauty around the storm, first part

**What it is** [TUNE], the look accepted by the author on 2026-12-26: mammatus and calm areas on the anvil, folds on the rear of the storm, a rainbow, the light on small clouds near the storm, the far field in the rain, and the field under the storm. The rays of the low sun and the bands of cloud toward the storm are the second part and not made yet. Files: `src/config/{cloud,rainbow,cumulus,rain,cloud-drawing,field}.ts`, `src/storm/cloud.ts`, `src/render/{cloud-nodes,cloud,cloud-light,rainbow-model,rainbow,rain-nodes,cumulus-nodes,ground}.ts`.

**Mammatus,** `mammatus`. Smooth pouches hang from the underside of the anvil and, with 0.6 of the strength, from the high side of the cloud over the rain. They are the round heads of the noise of the tower, up to 520 m deep, with a firm edge of 130 m instead of the soft one of the anvil.

- `cloudShapeAt` has a seventh value, `pouches`: 1 where the detail is that of the mammatus, -1 where it is that of the rear, see below. `cloud-nodes.ts` has the same formula. The detail stays between -1 and 1, so the bound for the rays holds.
- They begin 700 to 1500 m under the top of the anvil, so its upper face has none, not at its thin rim, and 1.5 to 5 km beside the tower. They form 500 to 1300 s after the anvil begins to spread.
- The size, 1 to 3 km, and the life of about 10 minutes are from [Wikipedia](https://en.wikipedia.org/wiki/Mammatus_cloud), a secondary source. The review behind it, Schultz et al. (2006), J. Atmos. Sci. 63, 2409-2435, could not be read.

**Areas,** `cloudDetail.areas`. The streaks of the anvil had one strength everywhere, and its side toward the evening sun was as even as corrugated iron. Now a smooth noise with a tile of 51.2 km makes areas in which only 0.12 of the streaks is left. It also pushes the streaks aside, by 0.7 km across the wind, so that they turn a little and differ in length. The mammatus hang where the streaks are weak.

**Folds of the rear,** `rearFolds`. From the rear one sees the side of the cloud over the rain face-on and lit by the evening sun. The heads of the mammatus have straight creases between them, which looked like paving stones there. So this side has a detail of its own from the smooth noise: broad folds up to 6 km wide (0.47), round pouches in patches (0.43) and weak streaks (0.1). The pouches are the noise folded at 0, with rounded creases. They end 1.5 to 4 km under the top, because at the rim they were knobs. Since the new form of the storm only storms without a neck under the anvil have them, `folds` in `cloudFrame`: with a neck this side has heads instead.

**Rainbow.** `rainbow-model.ts` calculates the light of a round drop without three.js, `rainbow.ts` draws it.

- *The colors* come from the rays of Descartes: 6000 rays into one drop, bent by the law of Snell, weakened by the formulas of Fresnel, and reflected inside once or twice. This is done every 5 nm from 390 to 700 nm. The refractive index of water is from IAPWS (1997), the colors of the wavelengths from Wyman, Sloan and Shirley (2013). Both formulas were written down from memory, the texts were not read again; the index was compared with 1.3330 of handbooks at 589 nm and is 1.3333.
- *The result* is blurred by the disc of the sun, 0.53°, and by 0.22° [TUNE] for the waves of light and for drops that are not round. The first bow is brightest at 41.9° in red, 41.5° in green and 40.8° in blue, the second one at 51.0°, 51.7° and 52.9°. Between them it is dark. Inside the first bow the sky is a little brighter than outside the second.
- *Where it is seen:* a small picture, a quarter as wide and as high, has the sunlight that falls on the drawn rain in each direction, with the shadow of the storm and the air. The table of colors is read in every pixel and multiplied by it. So there is a bow only where the sun shines on rain, only as far as a cloud or the tornado leaves the rain free, and with the sun higher than 42° the first bow is below the horizon. It has no tuned place.
- *The strength* is 1.7 times that of the formula [TUNE], a choice for the look: the rain of the game sends out more light of its own than real rain, and the bow would be pale before it.

**Small clouds near the storm.** Errors in their light made them white, or gave them a black rim.

- *No black rim.* What the storm lets through was read after the small cloud had been added. So a small cloud behind rain or behind a thin anvil had air before it as if in the sun. Now the air is dimmed as far as the nearest thing on the ray and then behind it, with what each lets through (`#addSmall`).
- *Neutral light.* Only the open sky above them is blue. The light from the horizon, the storm and the ground is nearly white. `cumulusDrawing.beside`, 0.55, is the share of the light of the hidden sky that they get from there, without the blue.
- *In the shadow of the storm* they got the light of the whole sky and of the whole ground added up, 3.4 times that of the anvil behind them, and hung white before it. Now their sides and bases get half of each, `inShadow`, because an upright side faces half of the sky and half of the ground. Toward the top the share of the sky grows to all of it. With 0.3 at every height the clouds before the open sky were slate gray. The color of the shadow acts only where less than 0.65 of the sky is open.
- *None at the anvil,* a wish of the author of 2026-12-26: before its dark underside a small cloud looked as if it were pasted on. The distances are in 2.10, "Near the storm".

**Shadows of small clouds on the field.**

- *Light in them,* `lowSun.besideSmall`. Under the storm the field gets little light from the upper sky. The light of the open horizon was added only where the storm itself hides the sun. So the shadow of a small cloud there kept 0.3 of the light at 20:00, by calculation, and from afar it was a black line along the horizon. Now it gets half of the light of that strip too and keeps 0.7, never more than the field around it.
- *Their soft edge.* The sun is a disc, so with a low sun a shadow has a wide edge: 750 m along the light with the sun at 7.6°. With the sun lower than about 20° the clouds are read at five places of the disc, `penumbra`.

**All of the rain before the ground.** Only a third of the rain is drawn, for the sky and the tornado behind it, see "Veil of rain" in 2.4c. The field behind the rain had the same thin rain before it and was sharp as far as the horizon. Now a ray that ends at the ground gets the rest of the rain too, `beforeGround`, behind everything else that the ray has met, so the tornado keeps its contrast. An error of a step counts three times there, so these rays take steps of at most 1/24 of their way.

**The field under the storm.**

- *The shadow of the storm* was lost at some places: plants got at least 0.35 of the light of the strip of sky at the horizon even where the storm hides all of it. With 0.12, `lowSun.stripOnField`, the shadow came back, but near the tornado the field was up to a quarter darker, and at 20:45 it had only 0.55 of its brightness of 20:30. Since 2026-12-28 it is 0.35 again: with it the author accepted the picture in motion and the lighter dusk, and `tests/browser/dusk.spec.ts` holds it. So the shadow of the storm on the field is weaker at these places. In the open it stays 0.9.
- *The feet of the stalks* were darker than the ground between them, so the stalks stood out from it, most of all where the wind lays them down: it made the ground brighter and not the feet. Now the ground close by has 0.45 of the light of the whole stand, `canopy.floorShade`, and the feet 0.5, whatever the wind does. By the law of Beer 8 to 22% of the light would reach the soil under wheat with a leaf area of 3 to 5; it is more here, because the drawn stand is thinner. Under plants lower than 0.3 m, corn and stubble, the ground is lighter than that. They are not on the map now.

**Private memory.** The largest shader, "cloud rays" of a clear day, now has 8124 of the 8192 bytes that WGSL allows. The detail of the anvil is a function of its own in the shader (`sheetOfAnvil`), so its variables do not count there.

**Checks without a GPU.** `tests/rainbow-model.test.ts`: the angles and the order of the colors of both bows, the dark band, no more light than falls on the drop. `tests/cloud.test.ts`: where the mammatus and the folds are, that the detail stays between -1 and 1, that they form late, and that the streaks are weak in some areas. `tests/field-shade.test.ts` compares only the two shares in the config; that the shader uses them like this was seen in pictures.

**Measured** on an Apple M4 Max in Chromium without a screen, WebGPU, 1920×1080, whole frames of still views, seed 1 at 1410 s. Bursts of 20 frames, main (94c6564) and this version in turn, 3 runs of 6 bursts each: the median of all bursts, and in brackets the middle half of them.

| View | Before | Now | More |
| --- | --- | --- | --- |
| Near the tornado, 18:00 | 5.66 ms (5.64 to 5.71) | 6.14 ms (6.12 to 6.25) | 0.48 ms |
| 45 km from the east | 3.66 ms (3.61 to 3.70) | 3.76 ms (3.73 to 3.84) | 0.10 ms |
| 44 km from the north | 4.19 ms (4.13 to 4.22) | 4.29 ms (4.26 to 4.31) | 0.10 ms |
| The same on an overcast day | 4.79 ms (4.77 to 4.81) | 4.95 ms (4.92 to 4.97) | 0.16 ms |
| The rear of the storm, 20:00 | 5.65 ms (5.64 to 5.66) | 6.00 ms (5.98 to 6.02) | 0.35 ms |
| The rainbow, 20:00 | 6.88 ms (6.85 to 6.90) | 7.16 ms (7.14 to 7.19) | 0.28 ms |

Where it goes near the tornado, from one run of each commit in between, so only roughly: 0.3 ms for the mammatus, the rainbow and the areas together, 0.05 ms for all of the rain before the ground, 0.15 ms for the light on small clouds and the field. No part was made faster. Not measured: the RTX 3060, other Macs, and the speed in Safari.

**Motion.** 30 s of the storm of seed 1 from 1400 s on, a picture every half second, from near the tornado and from the rear, and a camera that moves 200 m at the rainbow, a picture every 4 frames. The only jumps are flashes of lightning, at the same moments as before this task. Over 45 frames in a row the sky at the rear changes less from frame to frame than before, 0.017 instead of 0.029 of 255 on average, and at the rainbow 0.018 instead of 0.023. A person has not looked at it moving on a screen yet.

**Safari.** The engine of Safari, WebKit in a window of an own small program, opened a view near the tornado, the rainbow and an overcast day without an error. Not checked: Safari itself and the frame time in it.

### 2.10 Small cumulus

Files: `src/config/cumulus.ts`, `src/storm/cumulus.ts`, `src/render/cumulus-nodes.ts`, a few lines in `src/render/cloud.ts`. `cumulus=0` leaves them out, to compare the pictures.

```ts
const field = createCumulusField(sounding, indices, seed)   // in the thread of the storm, `moment.run.cumulus`; without three.js
// { base, thickest, cover, wind, lean, shapes, places, clouds }
// shapes: 1024×1024 cells of 40 m, 4 values: square of the height of the surface, thickness of the cloud, optical thickness, age
// places: 512×512 cells of 80 m, 4 values of 8 bits: way to the next cloud, the same for high ones, how torn, which go first near the storm
cumulusHeldBack(cloudField, state)                          // 0..1, how much the storm holds them down
cloud.cumulus.along(ray, limit)                             // { light, through, distance } in a shader
cloud.cumulus.sunOnGround(place, toSun)                     // 0..1, the shadow on the field
```

**What was measured.** Read: the papers, except where it says otherwise. ARM is the site in Oklahoma, near Kansas.

| Source | What it says | Here |
| --- | --- | --- |
| [Oktem, Romps 2021](https://escholarship.org/content/qt8vv2407d/qt8vv2407d.pdf), ARM, 129 days | Mean cover 12% at 14 h; by eye from a figure about 9% at 16 h and 1% at 18 h | About 11% on the usual day |
| The same | The width weighted by the area is about the height of the LCL | 1.0 to 1.2 heights of the LCL, for the parts of a bank |
| The same | 5% of the cover is from clouds below 480 m, and 5% from those above 3.8 km | None below 0.36 heights of the LCL, by choice |
| The same | From one cloud to the next 2.7 to 3.1 heights of the LCL | Much closer, in banks, by choice |
| [Romps et al. 2021](https://www.arm.gov/publications/other/P012360.pdf), ARM, 158 clouds | Thickness 500 ± 100 m. At the end the base lifts | 400 to 600 m for a width of 1 km |
| [Berg et al. 2006](https://arm.gov/publications/proceedings/conf16/extended_abs/berg_lk.pdf), ARM, summer | Cover 0.1 to 0.23 at 17 to 18 CST | 0.13 on the moist day |
| [Neggers et al. 2003](https://cdn.knmi.nl/system/data_center_publications/files/000/066/549/original/neggers_03_jas.pdf), simulations | The number goes with the width to the power of −1.7, and falls faster above a break | The same, with the break at 0.8 heights of the LCL [TUNE] |
| [Lareau et al. 2018](https://www.osti.gov/biblio/1454653), ARM, abstract | 37% of the clouds have sinking air at the base | 37% dissolve, 30 to 38% in single runs |
| [Vogelmann et al. 2012](https://ntrs.nasa.gov/api/citations/20140011365/downloads/20140011365.pdf), aircraft there | Water grows with the height over the base | Extinction 0.035 1/m 100 m over the base, growing with the height to the power of 2/3 |

**Base.** 1.3 heights of the LCL (`cumulusField.base`), 1297 m on the usual day. This is a choice of the author for the look: at 997 m the clouds seemed to hang too low. By the measurements the bases follow the LCL closely. For comparison, the mean base at ARM in the afternoon is 1.55 to 1.65 km, over all seasons and not for days with supercells, and a drier day of the game (12 g/kg near the ground) has its LCL at 1299 m. The factor moves only the base and with it the shadows. Cover, widths and distances count from the LCL itself. The base of the storm stays at the LCL.

**Amount and places.** The cover falls from 0.155 with an LCL of 600 m to 0.035 with 1600 m [TUNE]. Mean of seeds 1 to 5:

| Vapor near the ground | LCL | Cover | Clouds per 100 km² | Separate ones |
| --- | --- | --- | --- | --- |
| 12 g/kg | 1299 m | 0.06 | 20 | 2 |
| 14 g/kg | 997 m | 0.11 | 61 | 4 |
| 16 g/kg | 731 m | 0.13 | 147 | 9 |

All but 7% of the clouds stand in banks 10 heights of the LCL apart, where they run into each other. The author chose this from three versions with photos of Kansas beside them, because 0.22 of cover in evenly spread clouds looked like too many. The banks lie roughly along the wind. The clouds of one bank are of one age and go together near the storm. The map repeats after 41 km and drifts with the wind 300 m over the LCL.

**Shape.** A cloud is a heap of half ellipsoids on a flat base. So one height for each place from above holds its shape, and the way to its surface is a formula. The domes are bent by smooth hills and joined softly, or a bank would be a heap of balls. Thickness and age blend between neighbors: where they jumped from one cell to the next, the rim had teeth like a comb. Noise adds lumps, not on the base and not at its rim, and along the outline the surface is smoothed, or it had little teeth. A cloud narrower than 900 m is a row of bumps on one low foot; without the foot it looked like two balls stuck together. The tops lean with the shear.

**Light.** Two streams through the optical thickness of the column, which is spread sideways ([Marshak et al. 1998](https://ntrs.nasa.gov/api/citations/19980237538/downloads/19980237538.pdf)). So the base is dark under the thickest part and light at the rim. Toward the sun the density is read once near by, and the column twice farther on. The light near the storm and the soft edge of the shadows are in 2.34.

**Near the storm** there are none up to 6 km from the mesocyclone and all of them from 15 km on. Since 2.34 there are none under the anvil and up to 1.8 km outside its rim, and all of them from 7.5 km outside on; in between they shrink one after another (`cumulusNearStorm.anvil`). At the rim of its shadow, which a low sun moves far away, the older range holds: none from 4 km inside, all from 1.5 km outside (`shadow`). The sources are in `cumulusNearStorm`. `cumulusHeldAt` and `cumulusLife` on the CPU are the same rule as in the shader. Without a storm nothing holds them down.

**Far away** thin ones fade from 8 km on, and all between 10 and 28 km [TUNE], so the horizon is a soft band. Rays end there.

**Cost.** The cloud pass at 1920×1080 on the M4 Max, WebGPU, without cirrus, pages opened in a changing order, median in ms of 5 openings, for the second view of 6. Before is e7deabd, the version with twice the cover.

| View | Before | Now | `cumulus=0` |
| --- | --- | --- | --- |
| Clear side | 5.61 | 5.23 | 4.89 |
| By day, toward the storm | 6.13 | 5.64 | 4.86 |
| From above | 6.78 | 6.75 | 6.75 |

Other programs used the GPU. Single readings went from 4.1 to 34 ms, and the first run of the second view gave 6.79, 10.83 and 4.31, so it was repeated. The differences are not larger than the noise. Counted on the CPU over the cumulus alone, a ray from the ground takes 9.6 steps on average instead of 24.6. The maps take 0.3 to 0.45 s at the start of a run, in the thread of the storm, on a busy machine.

**Not checked:** a real sounding, a Retina window with this version, other computers, and the cost since the last corrections of the small clouds and of the rim. Pictures were taken while the camera turned and flew, and 60 of a running storm: no trails and no cloud that pops up were seen, and the largest changes from one to the next came also without the small clouds. Nobody has looked at it moving on a screen yet. On WebGL 2 only the pictures of the browser tests were compared.

**Accepted** by the author on 2026-12-25, with the corrections of the small clouds and of the rim described above, which he has not seen himself yet.

### 2.12 Cirrus

Files: `src/config/cirrus.ts`, `src/storm/cirrus.ts`, `src/render/cirrus-nodes.ts`, a few lines in `src/render/cloud.ts`. `cirrus=0` leaves it out, to compare the pictures.

```ts
const field = createCirrusField(sounding, seed)     // in the thread of the storm, `moment.run.cirrus`; without three.js
// { height, cover, wind, along, map }: 4 values of 8 bits for each of 512×512 cells, along the wind and to the left of it
tropopauseHeight(sounding)                          // m
cloud.cirrus.along(ray)                             // { light, through, distance } in a shader
```

**What was measured.** Read: the text of the papers, except where it says otherwise.

| Source | What it says |
| --- | --- |
| [Mace, Benson, Vernon 2006](https://kcg.chpc.utah.edu/group_page/jcli20060701.pdf), Table 2, radar in northern Oklahoma, six years | In spring cirrus is there 27% of the time, from 8.3 to 10.0 km; from May to September 23%, from 9.6 to 11.2 km. A layer is about 1.7 km thick. Its height follows the tropopause |
| [Deng, Mace 2008](https://kcg.chpc.utah.edu/group_page/2008jamc1949.pdf), Table 1, the same place | The median and the most frequent optical depth are 0.2 to 0.4. The mean is over 2 |
| [Atlas, Wang, Duda 2006](https://www.satcorps.smce.nasa.gov/site/doc-library/146-atlas_JAMC2006.pdf), lidar in Maryland, cirrus that grew from contrails | Streaks of falling ice are about 2 km wide and 2 km high. Optical depth 0.35 on average, 0.8 to 2 in the middle of a streak |
| [Worthington 2002](https://angeo.copernicus.org/articles/20/711/2002/angeo-20-711-2002.pdf), beginning of the paper | Streaks up to 60 km long, behind a mountain wave |
| [Thompson, Edwards 2000](https://spc.noaa.gov/publications/thompson/3may99/waf.htm), 3 May 1999 | Thick cirrus over western Oklahoma before the outbreak. The first supercell grew in a gap of it. One case: no statistics for days with supercells were found |
| [Järvinen et al. 2018](https://doi.org/10.5194/acp-18-15767-2018), known from a summary | Asymmetry 0.750 for rough ice crystals |
| [Forster et al. 2017](https://doi.org/10.5194/amt-10-2499-2017), known from a summary | About a quarter of the cirrus over Munich had a halo of 22 degrees |

**Shape.** A flat layer, 2 km below the tropopause of the sounding and between 8 and 12 km [TUNE]: 10 km on a generated day. It drifts with the wind at that height, and its streaks lie along it. The tropopause is the lowest place above 5 km from which on it gets colder by no more than 2 K/km, also on average over the next 2 km (WMO 1957, known from memory). The map holds streaks in groups, a smooth veil, clearings, and noise that bends the streaks. It repeats after 205 km along the wind and 82 km across it [TUNE]. The seed gives the share of the sky with ice, 0.4 to 0.65 [TUNE], from the stream `cirrus` (10). The moisture aloft is not used: it is the same at this height on every generated day.

**Drawing.** A ray meets the layer at one place, on a round earth. The map is read there twice, the second time 1.83 times larger [TUNE] for the clearings and the bends, so the two do not repeat together. The cirrus is before or behind the storm and the cumulus by its distance.

**Light.** Sunlight at its height, scattered once: a Henyey-Greenstein term and a tenth that goes to all sides, together with the asymmetry 0.75. Only 1 − 0.75 of the optical depth takes light from the sky behind, because most of the light goes on nearly in its direction. Toward the sun only 35% of the forward light is drawn, and with the sun below the horizon 88% of the sunlight [TUNE]: with all of it the rim of the anvil would not stand out. There is no halo, because rough crystals make none.

**In motion.** The picture is put together from several frames, and each pixel is moved by the distance of what it shows. A veil 30 km away behind the edge of a cumulus at 3 km pulled this distance away, and the edges left a faint trail when the camera flew sideways. So the distance of the cirrus counts only 1% beside other clouds (`distanceShare`).

Checked with frames of 1/60 s, one after another, WebGPU, at 1920×1080 and on a Retina window of 3456×1944. The camera turned by 20° a second, flew sideways with 80 m/s, or both, and the last frame was compared with the same view 90 frames after it stood still. Share of the pixels that differ by more than 8 of 255 levels:

| View and motion | `cirrus=0` | Before the change | Now |
| --- | --- | --- | --- |
| Clear side, seed 2, flight, 1080p | 0.066% | 0.086% | 0.068% |
| The same, Retina | 0.034% | 0.101% | 0.051% |
| 21 km south, anvil and cumulus before cirrus, flight, 1080p | 0.22% | 0.21% | 0.21% |
| The same, Retina | 0.42% | 0.41% | 0.41% |

The turns, the turn and flight together, and the flight at 3.5 km differ from `cirrus=0` by at most 0.03%, and the change hardly touched them. In 240 frames of a running storm no frame differs from the one before by more than usual, and the differences are not larger than with `cirrus=0`. The map of seed 1 begins again at 1994.9 s; pictures 0.3 s apart before, across and after this moment differ equally. Nobody has looked at it moving on a screen yet.

**Cost.** The cloud pass at 1920×1080 on the M4 Max, WebGPU, opened 5 times in a changing order, median in ms, before the change of `distanceShare`:

| View | Without this task | `cirrus=0` | With cirrus |
| --- | --- | --- | --- |
| Clear side, seed 2 | 5.94 | 5.84 | 5.85 |
| 21 km south | 6.79 | 7.34 | 6.84 |
| Toward the sun | 6.51 | 6.62 | 6.85 |

The noise is about ±0.5 ms, more than the cost. A version that did the work of the cirrus 21 times for each ray took 0.4 to 0.7 ms more, so once is about 0.02 to 0.03 ms. The map takes about 0.1 s at the start of a run, in the thread of the storm.

**Accepted** by the author on 2026-12-25, first the draft and then, on the same day, this version with the glow toward the sun and the pink of dusk a little weaker.

Measured again after that change, also on a Retina window, while other programs used the GPU: the readings went from 4.3 to 17 ms, and no difference between the three can be told from them.

**Not checked:** a real sounding, a reliable time on a Retina screen, and other computers. On WebGL 2 only paused pictures were looked at.

### Look footage

The usual look of the game: the author chose it from sketches and accepted it in motion on 2026-12-27. The clean picture stays as a setting, and all pictures and measurements before that day show it. `src/config/footage.ts`, `src/render/footage.ts`, `src/render/evening-exposure.ts`. All values are [TUNE], widths are in points of a picture with 720 rows.

The scene is drawn into a texture with 720 rows, then come three passes, in this order:

1. The tone mapping of the game, then the exposure of the evening; brightness and color are parted (YIQ).
2. The lens across: a Gaussian of 0.65 for the brightness, one 2.6 times as wide for the halo, 1.6 for the color.
3. The lens down (0.65, color 0.8), 0.25 of the difference to the halo is added, a gain for light places (none below a brightness of 0.33, all of it from 0.63 on), 1.05 by day and in the evening and none at night, the lights bend from 0.75, and last the noise. Dark places stay as dark as in the clean picture. The browser enlarges the canvas.

- **Noise.** Standard deviation 1.3% in the shadows, 0.4% in the lights, 0.15% in the color, times 0.7 by day and in the evening and 0.4 by night, smooth between a sun of 1° and -3° (the author, 2026-12-27). It is drawn once, 1024 points wide, and every frame shows another random place of it. It comes after everything that joins earlier frames.
- **Exposure of the evening.** A fixed curve for the height of the sun, not for the picture: a brightness `v` below 0.95 becomes `0.95 (v / 0.95)^(1 + 0.4 a)` and its color `1 + 0.28 a` times as rich. `a` is the product of: the sun, 0 above 16° and 1 from 9° to 1°, 0 again below -3°; the brightness, 0.5 up to 0.12 and 1 from 0.5 on, so that a dark tower keeps its volume; the height over the horizon, 0.2 at the horizon and 1 from a slope of 0.45 on, 0 on the ground.
- **Lighter rain in the evening** (accepted by the author in motion on 2026-12-28). The rain under the tower is warm, the hollow and the shaded tower are cold. Warm middle tones get only 0.4 of the darkening: smooth between 0 and 0.3 of (red - blue) / brightness while the sun is 7° high or more, between 0.3 and 0.7 from 2° down, where nearly everything is warm, and in between passing over; and fading out between a brightness of 0.6 and 0.78. The richer color stays.
- **Flashes.** The number of flashes does not change. The gain and the curves would make the changes between the strokes of one flash larger than the 10% that WCAG 2.3.1 begins to count, so the look lowers `glowLimit` to 0.75 of its value, and at night, where there is no gain, to 0.95 (`footage.flashes`). Both pass over between a sun of 1° and -3°, as the noise does (`nightfall`). Calculated in color for the whole path of the sun: at most 9.8% in between, at -0.75°, 9.6% at night and 9.7% by day; the clean picture has 9.8 to 9.96%. For that both pictures get 0.95 of `glowLimit` with a high sun, passing over from 28° to 45° (`glowAtNoon`): the stronger contrast of noon had 10.15%. `tests/footage.test.ts` checks it.
- With the clean picture none of the textures and passes are made, and its pixels are the same as before. The tests that compare pictures ask for it with `look=clean`.
- The benchmark flight still draws the clean picture.

### 2.9 Pictures for the acceptance

Ten views for step 3 of "Who judges the sky", with ten seeds. They were chosen from 46 pictures, by computing where the parts of the storm are. Each needs `panel=off&pause` too, a window of 1920×1080 and about 170 frames, because the cloud is built up over frames.

| Picture | View | Address |
| --- | --- | --- |
| 01 | No tornado, 5 km | `seed=23&storm=1140&time=18:00&camera=15970,5040,2,295,12` |
| 02 | Wide tornado, 9 km | `seed=383&storm=1360&time=16:00&camera=21747,4478,2,300,9` |
| 03 | The storm with its anvil, 20 km | `seed=18&storm=1330&time=16:00&camera=25852,-7931,2,326,14` |
| 04 | Rope, 4 km | `seed=17&storm=3360&time=16:30&camera=41044,16668,2,306,12` |
| 05 | New wall cloud before the RFD, 6 km | `seed=2&storm=1150&time=15:00&camera=15834,2533,2,320,11` |
| 06 | Tornado, 6 km | `seed=100&storm=2600&time=18:30&camera=36206,14446,2,280,11` |
| 07 | From the south, no tornado, 12 km | `seed=9&storm=1000&time=17:00&camera=13876,-5720,2,5,11` |
| 08 | Tornado near sunset, 7 km | `seed=20&storm=3000&time=20:05&camera=39215,15453,2,288,10` |
| 09 | Tornado, 2.2 km | `seed=1&storm=1400&time=15:30&camera=15806,7209,2,293,16` |
| 10 | Weak tornado, 12 km | `seed=109&storm=1200&time=17:30&camera=22602,1596,2,301,8` |

The pictures and the list of what they show are not in the repository, so that a judge does not find the answers here. The answers are not checked yet: only somebody who knows storms can do that.

**Corrections after the first set of these pictures,** tasks 2.20 to 2.22, accepted by the author on 2026-12-26: the rain, the tail cloud, the top of the funnel behind the wall cloud, the pattern of the base, the flanking line, wide tornadoes and the lower rim of the anvil. Left on purpose: rain near the azimuth of the sun, in 06 and 08, is brighter than the photons say, because the light of the evening was agreed.

All of them together cost 0.3 to 0.4 ms. Passes of the cloud alone, 1920×1080, M4 Max, headless Chromium, WebGPU, versions in turn, median of 8 rounds:

| View | Before | Now | Difference | The old version a second time |
| --- | --- | --- | --- | --- |
| Seed 1, 1230 s, 3 km, 15:00 | 4.44 ms | 4.76 ms | +0.34 ms | -0.04 ms |
| The same from 1.5 km | 5.42 ms | 5.77 ms | +0.38 ms | +0.11 ms |
| Seed 383, 1360 s, 3 km, 20:10 | 5.08 ms | 5.39 ms | +0.36 ms | +0.02 ms |
| Seed 1, 1215 s, 28 km from the south, with cumulus | 3.74 ms | 4.04 ms | +0.29 ms | +0.04 ms |

### 2.37 One tool for looking at the picture

`bun run look help` explains all of it. Five commands with the same parameters: `shots` (pictures), `sheet` ("now / after" with labels), `tremble` (how much a place trembles), `memory` (private memory of the shaders), `time` (ms per frame, still and in a flight). `bun run look views` lists the named views; they are in `tools/look/views.json`, with a Russian title for the sheets.

- A build is a built folder, or a commit or branch. That one is exported with `git archive`, gets the packages of its own `bun.lock` and is built in `<out>/builds/<commit>`, so uncommitted changes need a folder. An older branch builds too.
- `--build "draft/x?ratio=1.5"` adds that to the address of every view, so that two addresses of one build stand next to each other in a sheet or are measured in turn. Where the address asks for fewer pixels than the screen has, the picture and the trembling are those after the enlargement, as the screen shows them.
- The tool serves the builds itself. The server is a part of its process, and Playwright closes the browser, so nothing stays behind after an error or Ctrl+C.
- `tremble` draws frames 1/60 s apart by hand and takes |2b - a - c| / 2 of green for three frames in a row, so that a slow steady change counts as nothing. Compare only numbers of the same size, pixel ratio, area and mode. The frames that run before the measurement matter a little: without the wait of 0.5 s the mean differed by up to 1.7%.
- `time` in still views is the interval between frames without the limit of the display; the flight is the page `?benchmark` with that limit. Only one agent measures, with the marker file from the help, and nobody else draws meanwhile.
- `memory` adds up the variables with the same code as `tests/browser/shader-limits.spec.ts`.

### 2.38 The upper end of the rain

On 2026-12-27 the meteorologist saw sky between the top of the rain and the anvil in the views from the north and northwest, and a top cut off by a level line. Now snow hangs there from the anvil down into the rain: `rainSnow` in `src/config/rain.ts`, `RainNodes.#rainAndSnow`. The author accepted it in motion on 2026-12-28 as the fourth of four variants, and the other three were removed. The golden pictures of `tests/browser/cloud.spec.ts` were taken again after it and approved by the author on 2026-12-28.

- **Cause.** The particles of the map start at 4.5 to 11 km, but only within 4.5 km of the middle of the source. From there they sink while the wind carries them away, so the top of the rain comes down with the distance: 11 km at the source, 5 to 7 km along the axis of the rain, 2 to 4 km at its far side. The underside of the anvil is at 9 to 10 km and covers all of it. In four storms its underside is 4.3 to 4.8 km over the top of the rain in the median of all places with 1 mm/h or more. The line is level and sharp because 1 mm/h over 15 km has an optical thickness of 5, so all of the way from "hides everything" to "nothing" lies within one level of the map.
- **Repair,** only in the picture. The map, the radar and the rain of the game are the same. Above 3 km a second read of the map goes up only 0.2 m for every m, so what falls at 3 to 4.5 km stands for all of the way to the anvil. The larger one of this and the rain of the map is drawn. Weak precipitation fades below the height where it melts and not at the cloud, because snow falls slower than drops and there is more of it in the air. So its extinction is limited to 1.5e-4 1/m in the mean, the same up to the anvil.
- **No cloud above, no rain.** From the rim of the anvil inward it begins over 3 km. Without cloud above there is 0.15 to 0.22% of all rain, and less than that of the part over 3 km; lower down the map is drawn as it is.
- **Strands** from two sizes of the smooth noise, up to about 2.4 km wide, instead of the shafts. Each passes into the rain at another height, so there is no row of teeth. Up to 11 km from the mesocyclone they differ by a twentieth of their contrast, from 24 km on by all of it: near the core it is an even veil, in which no lean is seen.
- **Lean.** Single bands far from the core fall from cells that drift with the wind of the anvil, at 9.5 km. The wind below is weaker, so their lower ends stay behind. The difference of the wind at 6.5 and 4 km to that at 9.5 km gives the direction, for any day. With a fall of 3 m/s its size would be 1.8 and 4.7 m for every m in the storm of seed 1, toward the west; 0.75 and 1.75 are drawn, with an even bend between. The pattern moves on with the cells.
- **Color.** The light of the snow loses most of its color from 0 °C to 500 m below it, from 6 to 14 km from the mesocyclone on; at the tower the rain is as before. Right under the anvil the snow gets a quarter of the sunlight, 3.5 km lower all of it. With all of it the tops of the strands were a light row of teeth before the dark underside.
- **Corner at the tower.** The snow begins between 2.5 and 9 km along the axis of the rain from its rear end. Nearer it brightened the dark corner under the anvil.
- **Tried and not taken:** a thin curtain with the shafts of the rain up to the anvil; the snow also behind the tower, where it hung beside its lit side as a haze; the snow instead of the rain of the map, which laid bare the far rim of the anvil as a bright line in the views from the east; and strands that lean the other way, as from a source that moves with the storm.
- **Memory.** It is a function of its own in the shader, so its variables do not add to the shared 8192 bytes. The rays of the cloud take 7576 of 8192 bytes, with the light of a flash in the strands. `snowShare` at 0 leaves the snow out, for the comparisons with the map in `tests/helpers/storm-page.ts`.
- **Rainbow.** From the northeast the outer bow went on to 21 to 24° over the horizon. Over 16° nearly all of its light came from traces of rain under 0.1 mm/h, 1 to 10 km from the camera: the map has a wide fringe of them, which hides nothing and has no shade of its own. Now the bow comes in with the rain between 0.06 and 0.14 mm/h, and ends at 0 °C instead of 200 m over it (`rainbow.least`, `rainbow.melting`). Snow is only added near and above 0 °C, so the bow gets no more light than from the rain of the map.

### 2.39 The foot of the tower

On the remarks of the meteorologist, accepted by the author in motion on 2026-12-28. Only the drawing: the map, the radar, the cloud of the model and its tables and tests are the same.

- **Foot** (`towerFoot` in `src/config/rain.ts`, `RainNodes.#clearFoot`). From the rear the lit side of the tower ended at 4 to 5 km and below it was an even haze. *Cause:* a band of heavy rain, 2 to 4 km wide, stands 5 to 10 km before the middle of the tower, with an optical thickness of 3 to 5 for every km as drawn; `veil` leaves heavy rain whole. Without that rain the dark flat foot is seen; with clear air or without the shelf it is not. *Repair:* there the extinction comes near to 2e-4 1/m in the gaps between the shafts and to 2e-3 in the shafts, and no more. The limit comes after the shafts: before them, with one limit of 1.5e-4 for all, a gap was a hole, and the dark cloud behind it a wedge over the base. It is so only for a camera on the rear side, 4 to 8 km or more from the tower, so from the front and the left all rain stays. It goes with the extinction of the rain at the camera, 5e-5 to 2.5e-4 1/m, so one who drives into the rain finds all of it. Not on a day with a tornado wrapped in rain. *Left as it is by the author:* the foot is dark with a hard edge. It is hardly the wall of the tower: that is only a strip at the right edge, and the rest is the low cloud over the rain, 28% of white at 20:00 in the shade of its own sheet, with rain before it that `lowSun.real` leaves a fifth of the low sun. A trial with all of the sun on the wall alone, without the low air and without any shadow, gave 28.3% and is not kept; on the whole upright face of the low cloud it gave 28.5% and a thin bright line.
- **Shelf: left as it is.** The low sheet of cloud is up to 3.5 km wider than the rain and sticks out as a tongue where the rain is too thin to be seen. The author chose to keep it: its bright crown from the rear is the same corner, so every shorter end took light from the crown or drew a hard dark line along the top.

### 2.40 The snow under the anvil near sunset

`snowAtSunset` in `src/config/rain.ts`, `src/render/snow-light.ts`. Accepted by the author on 2026-12-28. Only the drawing.

- *Fault:* from the rear, 24 km, the snow of 2.38 stood before the anvil as a pale patch: at 20:45 brightness 55% against 41%, chroma 24 against 34.
- *Cause*, by switching off one part at a time: without the snow the patch is gone. The loss of `lowSun.real` ends at sunset, so the share of the sunlight on the snow goes from 0.20 at 20:25 to 0.96 at 20:45, while the anvil always has all of it, and `rainSnow.pale` takes its color.
- *Repair:* when the sun is under 3°, the snow has at most 0.65 of the sunlight, and between 5° and 0.5° the sunlight on it loses 0.6 of its color instead of 0.9. The light of the sky and of flashes on the snow stays as it is, so does all rain below the melting level and near the tower. At 20:45 the patch has a brightness of 47% and a chroma of 30.
- *Between two views:* with 0.35 and 0.45 the patch goes down to 36%, but from the front left the strands of the snow are no longer lit against the anvil.

### 2.41 Small clouds at dusk

`cumulusAtDusk` in `src/config/cumulus.ts`. Accepted by the author in motion on 2026-12-28. Only the drawing.

- *Fault:* at 20:45 a small cloud before the dark tower was a pale gray fleck, 35 to 39% of white against 14 to 25% beside it (storms 42 and 9, rear left).
- *Cause*, by switching off one light at a time: the sun gives it nothing any more. The light of the sky from above makes it bright, 35% with it and 16% without. The light from the side and from the ground is drawn without color, for the time when sun and sky together make gray. The shadow of the storm is not the cause: with all of it the cloud still has 26%, and is still gray. The cloud of storm 17 is blue because its base is seen, where little light from above arrives.
- *Repair:* with the sun from 1.2° down to -0.5° the tops lose 0.8 of the light from above, by the square of what the cloud over the place lets through, and the other light takes the color of the sky. The sunlight stays as it is. At 20:45 the two flecks have 25 to 26% and are blue. With all of the light from above gone they had 21%, but before clear sky the clouds were flat.

### 2.42 The player

Chosen by the author on 2026-12-28 from sketches. It replaces the debug panel on the usual page. `src/game/player`, values in `src/config/player.ts`, the cards in `src/config/moments.ts`, all words for the storm and the light in `src/game/player/texts.ts`. The settings for developers and the look stay in `src/debug`, and `src/main.ts` puts them into the tabs.

- **Panel:** 54 px high, 12 px from the edge, at most 1720 px wide. On a phone (up to 760 px) 128 px, over the home indicator. A phone on its side and a tablet have the panel of a computer with bars of 40 px, 88 px high. All colors are variables at the top of `player.css`. No blur behind it. It writes into the page only what has changed; while the storm stands still that is nothing.
- **Hidden when the page opens** (the author, 2026-12-28): over the picture is only "Show controls", also after a link. The button and P open the player. The hint comes when it is opened for the first time in this browser (`stormchaser.visited` in its storage). The button is quiet, has its full strength under the pointer and with the focus, and goes away while the pointer rests, but not before the player has been open once. M and ? do nothing while the player is hidden.
- **Style** (the author, 2026-12-28, sketches "style 4"): a black ground of 92%. A button has no shape at rest and is filled under the pointer; what is open or on has a thin gray outline inside, also the speeds 10 and 60; the keyboard has a white frame outside. Play is a gray disc with a white sign. Yellow is only the sun, the marked card, the open tab and the sliders of the settings.
- **Two bars** of 25 px without a gap, 40 px for the finger: the life of the storm from `buildTimeline`, and 12:00 to 21:30 or all 24 hours. That is what answers; drawn are 18 and 22 px, close to each other. A time outside of the useful hours shows all of them. The pointer catches the strongest moment of a tornado from 5 px. A drag stays with its bar and with the range it began on. Over the drawing lies a transparent slider of the browser, for the keyboard and for screen readers.
- **Handles:** a white triangle on the black above the bar of the storm, whose point reaches 3 px into it, so it covers nothing; at 55% while the storm is calculated. On the bar of the day a round sun. Sunset and sunrise are signs there, half a sun with an arrow, and step aside for it; an hour under it goes away (`stepAside`). Their exact time comes in the bubble from 13 px, with the focus of the keyboard, and the sunset in the value for screen readers.
- **Letters:** under the magnifier those on the orange are dark, and "tornado begins" and "ends" stand outside of it. Their contrast is at least 4.5:1, measured 7.1:1 or more on both bars, on a computer, a phone and under the magnifier. On the ground of the player the words of the buttons have at least 12:1, the small gray text 8.8:1, the gray outline of what is chosen 4.7:1 also under the pointer, the triangle 15:1, the sunset sign 14:1 on its plate, each before a white picture. The disc behind play stands out by only 1.5:1, but the white sign on it has 10:1. "Show controls" is quiet on purpose: 13:1 before a dark picture, 2.6:1 before a purely white one.
- **The camera goes along** with every jump of the storm: next tornado, another storm or weather, the bar, the arrows. It keeps its place from the middle of the storm (`StormState.pos`, where the tornado is too), its height and its view, and comes back exactly. While the storm plays at 1 and 10 times it stands. At 60 times it goes along, because the storm is out of the picture after about 10 s otherwise. A camera in the address counts for the first picture.
- **Sunset** on the bar is when the middle of the sun, lifted by the air, is on the horizon, 20:43 on 21 May. An almanac waits for the upper edge, about a minute more.
- **Cards:** seed, second, time of day and camera, with the weather of the seed. They set the speed to 1. A card is marked until a setting changes, the camera leaves its place by 5 m or 15 degrees, or the storm has played on for 2 minutes. Closed at every visit, also the first (the author, 2026-12-29); Moments and M open and close them, and that holds while the page is open, also when the player is hidden in between. The horizon of each lies above the open cards, also on a phone. `bun tools/moments/pictures.mjs <built folder>` makes the small pictures with the game; run it again after a change of the cards or of the look.
- **While the storm is calculated** the words say so, and all of the old picture stays: air, light and camera of a card come together with its storm. If its thread reports an error or gives no answer for 30 s (`playback.patience`), the player says "Calculation failed", a notice says what to do, and the next jump tries again.
- **Keys:** space, left and right (10 s, with Shift 1 min), comma and period (5 min of daylight), N, M, P, ? and Escape. They do not touch those of the flight. A focused bar takes the arrows for itself, a text field all keys. After a click with the mouse a button gives the focus back, so that space plays the storm.
- **Times:** the frames are measured only while the tab Dev is open, because the measurement draws every part of the picture in a pass of its own.
- **Speed of the calculation,** M4 Max, Chromium: at 60 times the storm keeps up exactly (1201 s in 20 s). A jump over 3:45 hours takes 0.23 s, one back to 0:23:30 0.16 s, another storm 1.2 s until it is seen.
