# Tornado chasing game plan

December 24, 2026

## What we are building

A browser semi-simulator of tornado chasing. The player reads the forecast, picks an area, finds a supercell, gets into position, films the tornado or deploys instruments, and gets away in time.

The main principle: everything visible in the sky, on radar, and in the behavior of the vehicle comes from a single atmospheric state. That is why knowing meteorology gives the player a real advantage.

**Decisions made**

- **Tone:** the storm is authentic, the controls are simple, a mistake costs the run.
- **Location:** a 64×64 km area, 40 by 40 miles, in the spirit of central Kansas, generated from a seed and new for every run (the author, 2026-12-26). The atmosphere matters more than a true copy (the author, 2026-12-25), so relief, fields, roads, towns and landmarks may be changed, moved or invented where it looks better. The source of its proportions is the real area Ellsworth–Wilson, center 38.71° N, 98.32° W, where the Smoky Hills meet the wheat plain: about a fifth is winter wheat and half is pasture on hills. The season is late May; no autumn. How it looks and sounds there: `docs/KANSAS_REFERENCE.md`, supplied by the author on 2026-12-25. It describes the real place, and the atmosphere still comes first.
- **Wheat and pasture come first** (the author, 2026-12-25): the land is mostly wheat fields, over which the wind runs in waves, and pastures on hills. When time or the frame budget is short, the fields get it, not the buildings.
- **Buildings stand far off in the fields** (the author, 2026-12-25): farms, barns, elevators, water towers and small towns are 200 to 400 m or more from the roads. A road passes a town, it does not run through it. The way there is closed by real things and not by invisible walls: fence, ditch, locked gate, soft ground, creek. The player can leave the road, but gets stuck easily. So buildings need only a medium level of detail, with a clean outline and believable walls, because the player films them through a long lens. No streets, shop fronts or interiors.
- **Near the road** there are poles, fences, ditches, signs, grass, sometimes a mailbox, and one kind of building: a simple fuel stop, a canopy with two pumps and no shop, which also gives shelter from hail.
- **Run:** 20–30 minutes. The chase happens in real time; waiting can be sped up.
- **Data:** open US datasets. Nothing from Google Maps goes into the game.
- **Technology:** TypeScript, three.js on WebGPU, Rapier physics.
- **Mode:** single-player. The storm simulation is deterministic so that a shared "storm of the day" and multiplayer can be added later.

**Not in the first version**

- multiplayer;
- phones;
- moving on foot inside buildings;
- a full fluid dynamics simulation of the cloud.

## Weather model

The storm is assembled from equations and simplified physical models. A browser cannot run a full simulation of the air motion inside a cloud in real time, so the places where we simplify are stated explicitly below.

| Phenomenon | What it follows from | Where we simplify |
| --- | --- | --- |
| Cloud base and top height, updraft strength | Lifting an air parcel through the temperature and moisture profile: CAPE, CIN, LCL, LFC, EL | The parcel rises from the ground and does not mix with dry air |
| Storm speed and heading | Winds aloft, [the Bunkers method](https://spc.noaa.gov/exper/soundings/help/vectors.html) | The vector is constant within a storm phase |
| Chance of a tornado | [The STP index](https://www.spc.noaa.gov/exper/soundings/help/stp.html): instability, inflow vorticity, wind shear, cloud base height | We convert the index to a probability; the seed decides the outcome |
| Rain, hail, radar echo | Trajectories of particles that fall and drift with the wind | The hook is built with a separate precipitation source |
| Cloud shape | Base at the LCL, anvil at the EL, anvil drift with the wind at that height | The overall shape is defined by formulas; noise adds the fine detail |
| Funnel | The vortex pressure field: cloud is visible where pressure has dropped to the condensation point | Condensation is instantaneous, although [in reality it lags](https://ojs.library.okstate.edu/osu/index.php/OAS/article/view/5104/4773) |
| Dust and debris | Near-ground wind above the lofting threshold, motion of objects with air drag | Debris does not affect the flow |
| Lightning and thunder | Updraft strength, sound delay of 1 second per 343 meters | The flash rate is tuned, not calculated |

**Glossary**

- **CAPE:** the energy that rising air gains. **CIN:** the barrier it has to overcome.
- **LCL:** the cloud base height. **LFC:** the height above which air rises on its own. **EL:** the anvil level.
- **Mesocyclone:** a rotating updraft. **Wall cloud:** a lowering of the base beneath it.
- **RFD:** the downdraft at the rear of the storm. **Hook:** the curved radar echo around the mesocyclone.
- **Seed:** the number from which all random outcomes of a run are derived.

### One wind for everything

At any point the wind is the sum of six parts: the height-dependent background, the inflow, the mesocyclone, the tornado, the rear-flank downdraft (RFD), and gusts. The same function moves the grass, the rain, the vehicle, the debris, and the radar data.

The tornado travels with the storm, so the wind is stronger to the right of its direction of travel than to the left. The player can use this when choosing a position.

### Life of a storm

1. **Tower.** A cloud with a flat dark base grows, and an anvil appears next to it.
2. **Organization.** A wall cloud lowers beneath the base, and the inflow pulls dust and grass toward the storm.
3. **RFD.** A bright clear slot opens in the clouds near the mesocyclone. This is the main visual cue for the player.
4. **Touchdown.** First dust at the ground, then the funnel. The tornado is dangerous even before the funnel reaches the ground.
5. **Maturity.** Width and strength change; a wide vortex develops subvortices.
6. **Decay.** The vortex narrows, tilts, and stretches into a rope.
7. **New cycle.** The next mesocyclone may form farther east.

Transitions depend on the storm state and the seed, not on a scenario timer.

### Busts

[At least 75% of supercells](https://repository.library.noaa.gov/view/noaa/48433/noaa_48433_DS1.pdf) do not produce a tornado. We keep this uncertainty, but a chase without a tornado must not be a wasted one: storm structure, hail, lightning, and a correctly read forecast all earn points.

### Where the weather comes from

- **Generated days:** the Weisman and Klemp profile with adjustable moisture and wind. Suitable for the "storm of the day".
- **Historical days:** soundings from the [Iowa State archive](https://mesonet.agron.iastate.edu/archive/raob). The player gets the atmosphere of a real day, but not an exact copy of the tornado that occurred.

## What the trial calculation showed

Four ideas were tested with a separate script on December 24, 2026. Three gave results usable in the game; the precipitation model worked only partially. The formulas were checked against MetPy 1.7: CAPE differs by no more than 2%, cloud base by 4 m, and SRH matches. The model has not yet been checked against real storms; that is stage 1.

### Moisture controls the storm

| Moisture at the ground, g/kg | CAPE, J/kg | Cloud base, m | Top, km |
| --- | --- | --- | --- |
| 12 | 920 | 1300 | 9.9 |
| 14 | 1890 | 1000 | 11.4 |
| 16 | 3070 | 730 | 12.2 |

A difference of 2 g/kg changes both the strength of the storm and the look of the sky. So the moisture forecast gives the player useful information.

### You cannot simply chase down a strong storm

| Environment | Wind shear 0–6 km, m/s | STP at 14 g/kg | Storm, km/h | Needed on the road grid, km/h |
| --- | --- | --- | --- | --- |
| Weak | 13 | 0.1 | 22 | 23 |
| Moderate | 23 | 0.7 | 40 | 55 |
| Strong | 32 | 1.7 | 61 | 86 |
| Extreme | 35 | 2.3 | 71 | 100 |

The stronger the environment, the closer the storm's heading is to the northeast diagonal, while the roads run along the cardinal directions. That makes interception the main skill: get ahead of the storm and let it come to you. The weather environment itself sets the difficulty.

### The funnel comes from pressure

| Base height under the mesocyclone, m | Wind at which the funnel reaches the ground, m/s |
| --- | --- |
| 400 | 48 |
| 600 | 59 |
| 800 | 68 |
| 1000 | 76 |

These are values for a Burgers–Rott vortex. For a Rankine profile they are 30% higher, so the vortex profile must be tuned against records of real tornadoes. The takeaway for the game: on a moist day the funnel is visible earlier, while on a dry day a dangerous vortex may be given away only by dust.

### The radar hook did not appear on its own

Ice that falls slowly and drifts with the wind produced a correct elongated rain area to the northeast of the storm. The hook and the precipitation-free zone under the updraft did not form even with strong rotation. We make them with a separate precipitation source that is wrapped around by the mesocyclone and the RFD, and check them against real radar images.

## Gameplay

The player is always solving one problem: getting close enough for the footage while keeping an escape road open.

### One run

1. **Forecast.** A map of moisture, instability, and wind. The player chooses the starting town and departure time.
2. **Target selection.** 2–4 storms grow on the map. Not every one will become a supercell.
3. **Interception.** Using radar and the sky, the player picks an intersection ahead of the storm, usually southeast of the mesocyclone.
4. **Work.** Filming or deploying instruments while watching the rain, the wind, and the tornado's path.
5. **Escape.** Most often south or east, along a road chosen in advance.
6. **Debrief.** The tornado's actual path overlaid on the player's route, with scores for the shots, measurements, and forecast.

### Mechanics

| Mechanic | What the player does | What a mistake costs |
| --- | --- | --- |
| Reading the sky | Looks for the base, the wall cloud, the bright RFD clear slot, the motion of cloud fragments | The tornado appears somewhere unexpected |
| Delayed radar | Compares the image with the sky and mentally shifts the echo forward | In 4.6 minutes a strong storm travels about 5 km |
| Road surface | Chooses between asphalt, gravel, and dirt | On wet dirt the vehicle loses speed or gets stuck |
| Hail | Goes around the core or takes shelter under a canopy | Cracks block the view, a window may be knocked out |
| Crosswind | Holds the lane, parks nose into the wind | Being pushed off the road, rollover |
| Filming | Chooses the spot, light, focal length, and shutter speed | Motion blur, a rain-wrapped tornado, a missed moment |
| Instruments | Places a probe on the expected path and drives away | No data, or no time to escape |
| Signal and fuel | Downloads the map and refuels in advance | Left without radar or unable to move |

We take the radar delay from the [NEXRAD scan modes](https://www.roc.noaa.gov/public-documents/operations-branch/VCP_Info_Sheet.pdf): a volume scan takes from 3 to 6 minutes. Radar also looks above the ground, so it shows a distant tornado only as rotation in the cloud.

### Danger

There is no health bar. Condition is made up of the windows, tires, engine, visibility, and traction. The run ends if the vehicle is lofted, rolled over, or pierced by debris. Footage shot before that is partially kept.

### Scoring

- **Shot:** visible structure, contrast, composition, tornado stage, sharpness.
- **Science:** the probe's distance from the center, the duration and completeness of the recording.
- **Forecast:** how accurately the area and time were chosen.
- **Safety:** whether at least one escape route was available at all times.

Proximity alone earns no points. Otherwise the best tactic would be to drive into the tornado.

### Progression

Money unlocks instruments, optics, tires, window protection, and a second vehicle. The main growth stays with the player: a journal collects the phenomena they have seen and explains them in short articles.

### Help for beginners

In "Mentor" mode a partner points out what matters in words: "rotation has started under the base", "rain is closing in on us from the north". In "Field" mode only the sky, the radar, and the instruments remain.

### Controls and sound

- Keyboard and mouse or a gamepad, with cab and exterior views.
- Instruments are built into the cab: a tablet with radar, a two-way radio, an anemometer.
- Thunder arrives with a physical delay. The roar of the tornado and the pounding of hail help with orientation when there is no visibility.

## Map and data

**Decided by the author on 2026-12-26: the map is generated, 64×64 km, and new for every run.** The same number gives the same map, so one that was liked can be played again. It is made in layers, each from the ones before it: relief, creeks, roads, towns, fields, trees. Stage 3 needs only roads and fields.

- **Why this size.** In 30 minutes a storm travels about 20 km on the usual day and 36 km on the strongest one (computed from the motion of the generated days). That leaves about 19 km on each side of the path in any weather. On 40×40 km it would be about 8 km on a strong day, and a map of 10×10 km is crossed within a quarter of an hour.
- **Few roads** (the author, 2026-12-26, chosen from three densities on the same land): about half of what a full one-mile grid with some gaps has. On the two sketched maps that is about 2300 km of road, 2.6 km on average from one crossing to the next, and roughly a third asphalt, 40% gravel and the rest dirt. Two highways north to south and one across, the other asphalt roads about 9 miles apart. Small roads are missing for several miles at once, more of them in the hills; some end nowhere, and every road can be reached from the highways. The density stays one setting, to be tuned when the author drives. The tablet has to show surfaces and dead ends clearly, because a way out of the path of a tornado may be missing.
- **Land of the sketch:** hills on about 30% of the map, almost all pasture; on the plain mostly wheat with some pasture and plowed fields; creeks that run down the relief with trees along them; 8 to 10 small towns, most on highways. The sketch is on the branch `draft/map-sketch`, a throwaway drawing from above and not code of the game.
- **Beyond the edge** the same fields go on to the horizon. There is no invisible wall: whoever drives far out ends the run.

The rest of this section, up to "Models", is the earlier plan to build the map from real data. It is kept as a source of proportions; nothing of it is downloaded for the generated map.

The first plan was to build the map in advance from open US data and serve it as our own files. The [Google Map Tiles](https://developers.google.com/maps/documentation/tile/policies) terms forbid caching the content, tracing objects from the imagery, and building terrain from it. So Google Maps remains only a tool for looking over the area.

| Layer | Source | Terms | Use |
| --- | --- | --- | --- |
| Terrain | USGS 3DEP | [Public domain](https://registry.opendata.aws/usgs-lidar/) | Elevations at 10 m spacing, finer near roads |
| Aerial imagery | USDA NAIP | [Free, with source attribution](https://registry.opendata.aws/naip) | Distant view and the base for field color |
| Crops | [USDA Cropland Data Layer](https://www.nass.usda.gov/Research_and_Science/Cropland/SARS1a.php), 10 m grid | Terms are not stated on the page, to be clarified | Wheat, corn, and pasture in their real places |
| Roads, buildings, poles | OpenStreetMap | [ODbL](https://www.openstreetmap.org/copyright): attribution and the same license for derived data | Road graph, settlements, power lines |

### Building the map

1. Choose the area: a regular road grid, one town, a grain elevator, a few dirt roads and creeks.
2. Bring all layers into a single local coordinate system in meters.
3. Cut into 1×1 km tiles with several levels of detail.
4. Build the road graph: surface, width, intersections, dead ends, bridges.
5. Place trees, poles, farms, and crops by seed-driven rules.
6. Manually check the roads and the places where the vehicle could get stuck.

### What to keep in mind

- NAIP imagery is taken during the growing season, often in summer. Field colors will have to be shifted toward May, when the wheat is still green.
- We keep OpenStreetMap data in a separate file so that the same-license condition does not affect the other materials.
- We do not carry over real residents' names, house numbers, or signs.

### Download size

Target: up to 50 MB before the game starts and up to 150 MB per run. Elevations for the whole area at 10 m spacing take 32 MB uncompressed. An image at 2.5 m resolution is 256 megapixels, roughly 16 MB at 0.5 bits per pixel. That is why we draw the close-up view procedurally.

## Models

We take the main models ready-made from free libraries and build the simple repeating shapes in code. The storm prototype needs no models; most of them are needed in stage 4.

| What | Where from | Stage |
| --- | --- | --- |
| Player's pickup with an interior | [Lightbody Lifted '85](https://sketchfab.com/3d-models/67beae18c3d24be68f9c8f0ec382d8e3), a fictional model | 4 |
| Grain elevator | [A complex in Fort Scott, Kansas](https://sketchfab.com/3d-models/1e08ba699f544bb7809126e99a53df46) | 4 |
| Houses and shed | [Fleetwood](https://sketchfab.com/3d-models/bd4f4d5b7fca476cb7d260a605192bc2), [American House](https://sketchfab.com/3d-models/798ffaeadacf4e08a2665785422fb45d), [metal shed](https://sketchfab.com/3d-models/2f48782f3c924079a2554113e086b539) | 4 |
| Poles, signs, trees | [Poles](https://sketchfab.com/3d-models/cbc37f2a61a9416eaa33aad157507670), [47 signs](https://sketchfab.com/3d-models/c39bf97110494b5db3de84165211f592), [cottonwoods](https://sketchfab.com/3d-models/c1de6e55a7f541639f750b6467ac24f3) | 4 |
| Radar tablet, interior parts | [NVIDIA dataset](https://huggingface.co/datasets/nvidia/simready-assets) | 4 |
| Debris: panels, pallets, drums, tires | NVIDIA dataset, [Poly Haven](https://polyhaven.com/models) | 5 |
| Roof instruments | [Two sensor racks](https://sketchfab.com/3d-models/2fb71c228e114496bfb32ee408451b99) | 5 |
| Water towers | A ball on a thin stem, built in code; an old "tin can" from [Generic Water Tower](https://sketchfab.com/3d-models/2a3963db4c1a41b2be7efccccdb0e597) | 4 |
| Other vehicles, pumpjack | [Cars](https://sketchfab.com/3d-models/20f9af9b8a404d5cb022ac6fe87f21f5), [pumpjack](https://sketchfab.com/3d-models/7c5fdd845bf54d3e80d954bd4b08c5b5) | 5 |
| Grain bins, fences, wires, crops, grass | Built in code | 4 |

- **Licenses:** CC0 and CC BY 4.0 only. The Sketchfab models in the table and the NVIDIA dataset are CC BY, so the game needs a Credits screen. Everything on Poly Haven is CC0.
- **Brands:** we do not use real cars or logos. A model license gives no rights to the brand.
- **Size:** all stage 4 models together take up to 25 MB after compression.
- **Main technical risk:** the NVIDIA dataset is stored as USD and is heavy. We first test the conversion to glTF on a single wood panel.

The full list, budgets, and preparation steps are in `docs/ASSETS.md`.

## Graphics

Realism rests on the sky, light, rain, and scale, so the storm gets the largest share of frame time.

| Part | How we do it |
| --- | --- |
| Cloud | Volumetric raymarching at reduced resolution with frame accumulation. Lighting is precomputed into a 3D texture and updated in parts |
| Tornado and dust | A separate pass with a fine step inside a cylinder around the vortex. The shape comes from the pressure field |
| Rain and hail | From a distance, curtains from the same precipitation map the radar uses. Up close, particles, drops, and cracks on the glass |
| Sky | Light scattering based on the real position of the sun over Kansas. Our own code, built on the best published methods. `@takram/three-atmosphere` 0.19.1 has a WebGPU version, but it requires React and several more libraries |
| Ground | Aerial imagery in the distance, fields by crop type up close, wet soil and cloud shadows |
| Grass and crops | Instances around the camera, bending with the shared wind field |
| Debris | Up to 3000 simple particles; large nearby objects take part in the physics |
| Vehicle and buildings | Ready-made models with a suitable license. There is no point in drawing them in code |

We are not using the ready-made clouds from [`@takram/three-clouds`](https://cdn.jsdelivr.net/npm/@takram/three-clouds@0.7.4/README.md): they are designed for layers, four at most, and do not work with WebGPU. Its accumulation and shadow techniques are useful; the license is MIT.

### Frame budget

Target: 60 frames per second at 1080p on an RTX 3060-class GPU, that is, 16.7 ms per frame. On integrated graphics, 30 frames with a simplified sky is enough. These are target numbers; there are no measurements yet.

Decided by the author on 2026-12-24: for now speed is measured on Macs: his M4 Max, a MacBook Air M2 and a MacBook Air M5, both with the plain chip, and a 16-inch MacBook Pro of 2019 with an Intel processor. This says nothing about an RTX 3060, so that target stays unchecked until there is a computer with a similar GPU.

| Part | Budget, ms |
| --- | --- |
| Cloud | 5.0 |
| Tornado and dust | 2.0 |
| Ground and roads | 2.0 |
| Grass and crops | 1.5 |
| Shadows | 1.5 |
| Rain and particles | 1.0 |
| Post-processing | 1.5 |
| Reserve | 2.2 |

If a frame does not fit, we first lower the cloud resolution, then the step count and the grass distance. Storm behavior does not depend on the quality settings.

## Code architecture

The weather simulation knows nothing about graphics. It can be run in tests without a browser and checked against meteorological calculations.

```mermaid
flowchart TD
  P["Atmospheric profile"] --> I["Day indices: CAPE, LCL, STP, heading"]
  I --> S["Storm state, 10 times per second"]
  R["Seed"] --> S
  S --> F["Shared fields: wind, precipitation, cloud and pressure"]
  F --> C["Vehicle"]
  F --> V["Picture"]
  F --> D["Radar"]
  F --> A["Sound"]
  F --> G["Scoring"]
```

Atmospheric profile · heat, moisture, wind\
Day indices · CAPE, LCL, STP, heading\
Seed · random outcomes\
Storm state · phase, position, strength, 10 times per second\
Shared fields · Wind · from background to tornado · Precipitation · rain, hail, hook · Cloud and pressure · base, tower, funnel\
Vehicle · drift, traction, · damage · Picture · sky, rain, · grass, dust · Radar · echo, rotation, · delay · Sound · wind, thunder, · hail · Scoring · shot, measurements, · forecast

### Modules

| Module | Responsible for | Depends on |
| --- | --- | --- |
| `atmosphere` | Profile, parcel ascent, hodograph, indices | Nothing |
| `storm` | Phases, motion, wind, precipitation, vortex pressure | `atmosphere` |
| `world` | Tiles, terrain, road graph, surface | Prebuilt map data |
| `vehicle` | Suspension, traction, drift, damage | `storm`, `world`, Rapier |
| `radar` | Delayed volume scan, beam height, echo, velocity | `storm` |
| `render` | Sky, storm, ground, particles | `storm`, `world`, three.js |
| `audio` | Wind, thunder, hail, two-way radio | `storm`, `vehicle` |
| `game` | Forecast, objectives, scoring, progress, saves | All simulation modules |
| `tools/map` | Building the map from source data | Python, GDAL |

### Rules

- **Time step.** The storm is computed 10 times per second in a separate thread, the vehicle 60 times, and the picture smooths the gaps.
- **Wind in two places.** Both the CPU and the GPU need the function. An automated test compares the two versions at the same points.
- **Repeatability.** Randomness comes only from the seed. Functions such as `Math.sin` may give different last digits in different browsers, so the "storm of the day" calculation has to run on our own tables or in WASM.
- **Vehicle physics.** The regular Rapier build is repeatable only on the same machine. For comparing runs between computers there is [a separate deterministic build](https://app.unpkg.com/@dimforge/rapier3d@0.17.3/files/README.md).
- **Shaders.** We write in TSL from the start: `WebGPURenderer` [does not support](https://threejs.org/manual/en/webgpurenderer) `ShaderMaterial` and `EffectComposer`.
- **Versions.** We pin the three.js version and update it as a separate task with screenshot comparison.

## Stages

First we test the two main risks: whether a beautiful storm is achievable in a browser and whether the chase is fun. We do the map and content only after that.

```mermaid
flowchart LR
  E0["0. Skeleton"] --> E1["1. Atmosphere"]
  E1 --> E2["2. Storm"]
  E1 --> E3["3. Chase"]
  E2 --> G1{"Beautiful and fun?"}
  E3 --> G1
  G1 -->|no| X["Change the concept"]
  G1 -->|yes| E4["4. Complete run"]
  E4 --> G2{"Holds 60 FPS?"}
  G2 -->|no| Y["Simplify the sky"] --> E4
  G2 -->|yes| E4a["4a. Night"]
  E4a --> E5["5. Full game"]
  E5 --> E6["6. Release"]
```

0\. Skeleton · build and measurements\
1\. Atmosphere · calculation and verification\
2\. Storm · sky and tornado\
3\. Chase · vehicle and radar\
Beautiful and · fun? · no: change the concept · yes\
4\. Complete run · relief, creeks, towns on the map\
Holds · 60 FPS? · no: simplify the sky · yes\
4a\. Night · moon, stars, lights\
5\. Full game · several storms, days\
6\. Release · tutorial, quality

### Stage 0. Skeleton

- [x] Repository: TypeScript, Vite, type checking, tests, automated build
- [x] Empty scene on `WebGPURenderer` with a WebGL 2 fallback
- [x] Debug panel: frame time per pass, seed, atmosphere sliders
- [x] Test scene for measurements and screenshot comparison

**Done when** the scene opens from a link and the time of each pass is written to a report.

### Stage 1. Atmosphere without graphics

- [x] Weisman and Klemp profile, reading real soundings
- [x] CAPE, CIN, LCL, LFC, EL, wind shear, SRH, Bunkers motion, STP
- [x] Storm phases and seed-driven tornado probability
- [x] Shared wind function and vortex pressure
- [x] Precipitation trajectories, separate hook source
- [x] 2D viewer: radar, wind, tornado path

**Done when** the tests pass on the reference numbers from the golden.json file. On 20 real soundings, CAPE and SRH differ from MetPy by no more than 5%, LCL by no more than 50 m, and storm motion by no more than 1 m/s. The same seed always gives the same storm.

### Stage 2. Storm prototype

**Closed by the author on 2026-12-28.** What is still unchecked below was put off or is optional and does not hold the chase up.

- [x] Cloud: tower, base, anvil, wall cloud, RFD clear slot
- [x] Funnel from pressure, dust, rope stage
- [x] Rain curtains, light by time of day, lightning
- [x] Colors of the storm: less gray, checked with the author on several variants side by side (his wish of 2026-12-25)
- [x] Field, grass in the wind, free camera
- [x] Edits after the tornado research, before the work on speed. The author chose the soft one of two variants on 2026-12-25. First a draft beside the photos, tests and documents after his "yes". Where a photo and the measurements of the research disagree, the measurements decide: sizes, speeds, times and heights never come from a photo
  - [x] Rope: weaker wind, about 50 m/s near the axis instead of 71–86 (measured 40–60). Changes stage 1 and the danger for the player
  - [x] Birth: some tornadoes get a weak stage of 2–5 minutes, dust already turns, the funnel comes down and goes back up. Changes stage 1 and the danger for the player
  - [x] Width does not depend on the strength (now the correlation is 0.3), so thin and strong tornadoes happen. Changes stage 1
  - [x] Wall cloud lower: 0.55 of the base height instead of 0.7 (two measured storms: 0.4–0.5), with a crooked, torn edge. Changes stage 1
  - [x] Cloud: large smooth grooves on the side of the tower; near the funnel the bands stay, as arcs in tiers with torn, light edges (made much softer by the author's choice); the rest of the underside calmer; torn tail that gets thinner; smooth anvil with a small dome
  - [x] Funnel and dust, picture only: almost smooth column with faint cross bands instead of twisted strands, torn wisps at its sides, no seam at the wall cloud. Dark, wide funnels often open into the cloud with a wide smooth flare; it stays near the cloud, below it the width comes from the pressure formula as now, and a stovepipe keeps almost the same width. Thin funnels slimmer, the rope thinner. Check three positions of the sun: behind the viewer (light funnel on dark rain), at the side (warm strip and deep shadow), opposite (dark silhouette)
  - [x] Dust by the kind of ground: over grass and wheat little of it, gray-brown and see-through; over bare or ploughed soil much more, red-brown, and it may hide the lower funnel. Our field is grass, the second kind waits for a map with bare fields. As in the research, everywhere: grainy, first at the ground and only then the funnel, several times wider than the funnel (measured 3.7 and 5.7), with a soft transition to it. Changed by the author's choice: over grass it stays reddish and denser, a low skirt as before the research (later the same day less red, from three versions)
  - [x] Light strip between the dark base and the field, cream or yellow with a low sun, with streaks of rain seen against it. Only where the sky under the base is open, not on the side of the heavy rain
  - [x] Tilt: check in the draft that it can be seen, the bottom of the funnel moved away from its top. The direction stays near the motion of the storm, and it grows toward the rope. Seen in the pictures of the rope; the column of the mature tornado looks nearly upright
  - [x] Teal by day a little duller, gray-blue for weak storms: shown side by side, the author chose the duller one
- [x] Speed: no stutter on the M4 Max, frame inside the budget with the accepted look. Measured without a screen: at most about 10 ms at 1080p and on a Retina window of 3456×1944
  - Possible improvements from [`@takram/three-clouds`](https://github.com/takram-design-engineering/three-geospatial/tree/main/packages/clouds) (MIT, only the techniques, no new dependency; name the authors if code is carried over). Each one changes the picture: first measure the gain, then show the author both versions side by side and in motion, and keep it only after his "yes"
    - [x] Fewer rays for the cloud, accepted by the author on 2026-12-25: one for 16 pixels in a frame instead of one for 4, the rest from earlier frames. First only on Retina screens, where the number of rays then stays near that of a 1080p screen. Watch for trails and blur at the funnel and the torn edges; the authors name both as known faults
    - [ ] Not needed now, there is no more grain than before. Smoother noise for the rays: blue noise made for several frames instead of the simple one, for less grain with few rays. Make our own texture or check the license of theirs first
    - [ ] What to turn off at the lower quality level, for the item "Two quality levels" of stage 6: fine detail of the cloud, rays of the sun, fewer steps toward the sun, a ray that ends earlier. Agreed on 2026-12-25: on a usual screen a ray for 3×3 pixels at the full level and for 4×4 at the simple one
- [ ] Clouds around the storm, after the work on speed: small cumulus on the clear side, their number and height from the moisture of the day, with shadows on the field, and a thin veil of cirrus. Optional, if the frame has time left: scud under the base near the wall cloud, a rainbow opposite the sun, and rays of the sun from behind the cloud. Close to a strong storm there are fewer cumulus: it suppresses them. Agreed with the author on 2026-12-25
  - [x] Small cumulus: the amount follows the moisture of the day, most of them stand in a few banks with wide empty sky between. On 2026-12-25 the author chose this version ("fewer and in groups") and a base of 1300 m on the usual day, higher than the LCL. He accepted the look on the same day and asked for two last corrections: small clouds looked like two balls stuck together, and the rim of a near bank had little teeth
  - [x] A thin veil of cirrus: height and direction from the sounding, streaks and amount from the seed. Accepted by the author on 2026-12-25, then the glow toward the sun and the pink of dusk made a little weaker, as he allowed
- [x] Wheat of late May with waves of the wind (his wish of 2026-12-25): short crests run over the field with the wind of the storm, by measurements of real wheat; ears that catch a low sun; neighboring fields green, green-gold or nearly golden. Only the picture, the danger for the player is the same. Accepted by the author on 2026-12-25 on two conditions, both worked in: no pattern like ripples in sand from above, no dark round spot close to the camera. The cost is still to be measured
- [x] Wheat on every field, up to the waist (0.9 m), all the same until the map of stage 3 (his wish of 2026-12-26). The mixture of crops is kept and can be switched on again
- [x] Last corrections of the look, wished by the author on 2026-12-26 for the next day. The numbers are those of the ten pictures for the acceptance:
  - [x] 05 (seed 2, 1150 s): the tail cloud was a finely speckled patch beside the smooth cloud, with a loose dark piece at its end. Corrected, accepted by the author on 2026-12-26
  - [x] 02 (seed 383, 1360 s): the tail cloud was a smooth pointed blade. Now its edge is uneven and torn, accepted by the author on 2026-12-26
  - [x] 09 (seed 1, 1400 s, 15:30): the dust was orange on the left and almost black on the right under an evenly gray sky. Now it is gray-beige with a dark brown side: an even light was flat, so the difference that gives it volume stays. Accepted by the author on 2026-12-26
- [ ] Later, after the work on speed, from the same research
  - [x] Small vortices inside a wide tornado, the calculation: uneven, each lives 10–20 seconds, two or three at once most of the time. In the wind and the pressure; dangerous wind reaches less far than before, accepted by the author on 2026-12-25
  - [ ] Small vortices inside a wide tornado, the look. Put off by the author on 2026-12-25: from close by the drafts looked like foreign blots. The draft is on the branch `draft/small-vortices-look`
  - [x] Rare tornadoes up to 1.5 km wide (measured: 10–15% are wider than 1 km between the strongest winds; now 12.5%, before there were none)

The tasks 2.1–2.9 and their order are in section 10 of `SPEC.md`.

**Accepted** by the author on 2026-12-26. The frame on the M4 Max: 8.1 to 8.9 ms in the median, 95% below 12.9 ms, 2 of 7204 frames over 16.7 ms, each the first of its flight, measured in a browser without a screen. What is still open above does not hold the stage: the look of the small vortices, smoother noise, and the optional scud, rainbow and rays of the sun.

**Done when** a frame fits into 16.7 ms on the M4 Max and the author accepts the look of the storm. The speed on the other computers and the judgment of people who know storms are checks outside the stages, see below.

### Weather before stage 3

Decided by the author on 2026-12-26, after his research of the sky around tornadoes: the sky was too blue, and every day looked the same. Three kinds are added, one after another; the chase begins after them. Blue sky stays: on clear days, and on the others high up and far from the storm, because it is beautiful there.

- [x] 2.31 Haze of different strength from day to day: it whitens the horizon and hides what is far away. It follows the moisture of the day, which the seed draws: moist days are hazier, with lower clouds and more tornadoes
- [x] 2.32 A tornado wrapped in rain, on a quarter of the days: thin glowing curtains go around the funnel, soften it from the east and hide it for a while from the south and southwest. Some flashes light it from behind
- [x] 2.33 An overcast day, on an eighth of the days: closed cloud and dull light around the storm
  - Decided by the author on 2026-12-26 by pictures: gaps with pale blue sky far from the storm, closed near it. He likes the lumpy underside seen from the west
  - The look accepted by the author on 2026-12-26, and his addition: farther toward the horizon the cloud passes into blue sky. It breaks up between 24 and 42 km from the mesocyclone
  - Accepted by the author on 2026-12-26 with cumulus and cirrus behind the edge of the layer; more work on the look later, if it is needed
- [x] 2.34 Beauty around the storm, agreed on 2026-12-26: rainbow, rays of the low sun, mammatus, bands of cloud that lead to the storm from the east and southeast
  - First part done, its look accepted by the author on 2026-12-26: mammatus, rainbow, light on the small clouds, the horizon in rain, the field under the storm
  - The new form of the storm, accepted provisionally by the author on 2026-12-27 after a look in motion: branch `draft/form-6b-joined`, not on `main` yet. One round tower, a low shelf that dissolves in the rain, a calm lit side of the tower, no trembling, a rainbow only in liquid rain. Still to do before the final word, in this order:
    1. Take away the thin light strip on the upper edge of the shelf under the tower
    2. Try the ideas for more speed that may change the picture, each as a sheet "now / after" and in motion, kept only after the author's "yes" (his order of 2026-12-27): the pixel ratio of 1.5 on Retina screens (done, see 2.36); the cloud without its smallest size of lumps (chosen by the author on 2026-12-27: 0.7 ms less at 3 km from the tornado, nothing from afar; without the two smallest the wall cloud became too smooth); fewer rays in calm parts of the sky (the picture accepted by the author in motion on 2026-12-27; 2 to 4 ms less from 22 to 30 km while the camera stands. The 0.7 ms more near the tornado are gone: closer than 10 km and while turning the frame costs what it did before. Lightning switches the saving off, in the stormy part of the run for about half of the time). The large form from a table waits until the form is final
    3. The remarks of the meteorologist, one after another:
       - Sky between the rain and the anvil: the author chose the fuller curtain of snow (variant 2) on 2026-12-27, with three corrections: it goes into the cloud without an edge, its strands are uneven and lean with the wind, and snow is milkier than rain. Branch `draft/rain-to-anvil`, only the picture changes, not the radar or the rain at the ground
         - Second round, agreed the same day: beyond about 15 km the strands lean the other way, their lower ends lag toward the tower; snow melts below the level of 0 °C; the tops dissolve in the shade of the anvil; the curtain begins a little farther from the tower; the rainbow shines only in drops and does not reach so high
         - **Accepted in motion by the author on 2026-12-28 as `curtain=4`, the usual picture from now on:** the corner at the tower stays dark, for the contrast. The older trial curtains are removed when the light of flashes in the rain is joined
       - The foot of the tower is lost in haze from the rear. A possible cause: the rain begins 5.6 km behind the tower and hides it. To move it would change the rain at the ground and the radar
       - The low shelf sticks out 3 to 4 km beside the tower, to the left of the storm
       - Seen on the way, not decided: ice melts at 4.8 to 4.0 km, above the level of 0 °C at 3.7 km, in nature below it; a light upright line at the top of the view `bub1600`, a bright straight one at the right in `all5`
    4. Repair the 32 failing tests, check Safari, join with `main`
  - The time of a frame is measured only when the look of 2.34 is finished (the author, 2026-12-27), because later changes of the picture would spoil the result. Then the cause of the stuttering is looked for and the collected ideas for more speed are tried, both before stage 3
  - From the opinion of the graphics engineer on the author's notes about weather in games, agreed on 2026-12-27:
    - Named views from under the storm with the camera looking up, about 1 to 1.5 km from the tornado, for `bun run look`. They are part of the measurement of the frame, because an average view does not show the worst case
    - [x] No motion vectors for the funnel. The joining of frames follows the camera and the travel of the storm, but not its turning, so the pattern could be smeared. The author looked at it in motion and paused from 0.5, 1.5 and 3 km on 2026-12-27 and saw nothing wrong
    - No flat 2D pictures of rain: they would save little and could not hang between parts of the cloud or around the tornado. In the measurement of the frame the far rain is also switched off once. If that saves more than 0.5 ms from afar, a small map of dry places is tried, over which the rays jump
    - During a flash of lightning all rays are drawn, also when calm parts of the sky get fewer. So no mask for lightning is needed
  - From the first review of the visual designer, for later: from 35 to 50 km the evening storm has no really dark place and looks light, and nothing of known size stands at the horizon, which comes with the map
  - **A look like real footage, on trial since 2026-12-27.** The author: overall softness with noise over it looks real, like video. The whole picture, ground and wheat too, is drawn at 720 lines and enlarged, with a common softness, light noise of a camera that is stronger in the shadows, soft highlights, and in the evening an exposure that follows the bright cloud. No date and no faults of a tape, these stay with the VHS mode (`docs/VHS.md`). Radar, interface and menus stay sharp
    - If the author likes the trial in motion, this becomes the usual look, and the clean picture stays as a setting. Until then nothing changes
    - **Accepted in motion by the author on 2026-12-27: it becomes the usual look, clean is a setting.** Branch `draft/footage`. Being corrected after the visual designer: dark places do not get lighter, the tower near the tornado keeps its volume in the evening, noise 0.7 by day and 0.4 at night
    - Measured with the storm paused, without the film: near the tornado 8.0 ms and 6.0 at 720 lines, under the storm looking up 10.7 and 5.9, from 22 to 30 km about a third less. 480 lines save no more than 720
    - The time that stays comes from heavy rays that lie side by side just above the horizon, so that parts of the graphics card seem to wait. On trial at 720 lines on `draft/soft-cloud`, storm paused, without the film: rays in mixed order, light grid and funnel in one pass, and a spread light grid together take 4.4 instead of 6.0 ms near the tornado and 5.4 instead of 5.9 under the storm. Not finished: pictures of the one pass, motion, far views, turning. The table of the large form still waits for the final form of the storm
    - Remaining risks: noise that tires after an hour, a thin funnel that is lost from afar below 720 lines
    - Rejected in motion: the cloud alone 2, 4 and 8 times coarser, "like problems with one's eyesight". Fewer rays in calm sky stay
  - **Rain under the tower is too dark,** noticed by the author on 2026-12-27 and confirmed by the meteorologist. Two repairs, decided the same day, on trial until the author has seen them:
    - **Accepted in motion by the author on 2026-12-28:** the light of a flash reaches the rain and the snow under the tower and fades smoothly downward (0.6 of the first try), and dense strands before a flash are told apart from the gaps. Branch `draft/flash-in-rain`. No place on the screen has three flashes in a second (WCAG 2.3.1). Known: the brightest single gap is 1.6 times as light as its neighbors, the meteorologist would allow 1.35
    - **Accepted in motion by the author on 2026-12-28:** the evening exposure of the footage look spares warm middle tones, so the rain under the tower keeps its light (33 instead of 24% of white) and the hollow stays dark. Toward sunset the threshold of warmth moves with the sun, so that the whole storm does not get lighter; this part is calculated, pictures follow
  - **Evening up to sunset:**
    - **Dusk is too dark,** found by the author at the tornado at 20:45. The field falls to 0.2 to 0.3% of white, which is darker than the moonlit night after it (2 to 3%), and at 21:00 nearly everything is black. Proposal of the visual designer: field 1 to 1.5% and nearly gray, dark places of the cloud about 1.7 times as light together with their relief, funnel dark before the bright strip, and a passage into the moonlit night without a black gap. Decided by the author from the sketch on 2026-12-28: the evening up to about 20:45 is made lighter now, on `draft/dusk`. Chosen from a second sheet the same day: cloud and field as in the sketch, the bright strip at the horizon 20 to 25% instead of 9, so that the funnel stands out and the sunset still glows (the meteorologist had asked for more contrast with the field). **Accepted in motion by the author on 2026-12-28** (a1b08e3), joined into `draft/evening`. The passage into the moonlit night comes with stage 4a, also the anvil that loses its light within four minutes around 20:54
    - **Repaired, the author sees neither mesh nor stutter any more (2026-12-28):** when the time of day ran, a fine mesh appeared on sky and rain, found by the author; with the time standing still there was none. In the chase the clock runs, and the mesh is there at real speed too. Cause: every change of the sun counted as a jump in time, so the collected picture of the cloud was thrown away in each frame. A small repair (3488dc1: only a jump of the sun by more than 0.05° counts) brings the detail back to that of the standing clock, and the light of the whole cloud is no longer computed twice in a frame. Joined into `draft/evening` (5ceeef2) with a test. The clock of the chase has to set the time before `cloud.show` in each frame
    - A jump of the light at sunset (20:43), which would have spoiled the passage from sun to moon, is repaired on `draft/footage`: the field under the storm lost its shadow when the direction to the sun pointed below the horizon
  - **Night, moon and stars** have a stage of their own since 2026-12-28 (the author), see "Stage 4a. Night". The day of the game stays 21 May 2016, the day of the full moon
  - **State at the end of 2026-12-28:** the footage look, the curtain of snow, the light of flashes in the rain and the calculations of the night sky are joined on `draft/evening`. Next steps begin there. Since 2026-12-28 it also holds the faster rays (checked in still pictures, in motion near, under and far, shader memory), and only one curtain of snow is left. Frame on the joined version ae286f9 (M4 Max, browser without a screen, 720 rows, ratio 1.5, storm paused): 3.6 to 5.7 ms in seven views, 0.3 to 1.5 ms less than before the faster rays; flashes and dusk cost less than the scatter of 0.2 ms, the curtain of snow 0.3 to 0.6 ms. Single frames of 16 to 27 ms in these series come from measuring without the limit of the display: at 60 pictures a second there were none in 8 seconds, standing and turning (one round each). A drive of 90 seconds straight ahead with the storm running, over two changes of the rain maps, had no frame over 16.8 ms at 60 pictures a second and none over 9.4 ms in a window at 120 (5ceeef2, one run each). Safari and other computers are not checked. A running storm and a burning flash are not measured. Numbers: `.scratch/performance/2026-12-27-radical.md`
  - **Foot of the tower and shelf,** on `draft/tower-foot`. From the rear a band of heavy rain 5 to 10 km before the tower hides the foot. Decided by the author on 2026-12-28, in the picture only:
    - Foot: the rain of the second trial, thin gaps (2e-4 1/m) and denser strands (2e-3). The golden part comes down through the curtain; the tornado is a faint hint from behind at 12 to 18 km and hidden once one enters the rain. **Accepted in motion by the author on 2026-12-28** and the usual picture since then (7b203f8 on `draft/evening`)
    - Shelf: stays as it is. Its bright crown at 19:00 and the tongue beside the tower are the same piece of cloud, so a shorter shelf loses the crown
    - The light stays as it is (the author, 2026-12-28). A trial of more low sun on the wall of the tower changed nothing: what is dark there is the low cloud and the rain before it, and light on the rain takes the strands away
    - Snow at dusk, **accepted by the author on 2026-12-28** (the usual picture since aff670c on `draft/evening`): near sunset the curtain of snow gets at most 0.65 of the low sun and keeps more of its color, so that it no longer stands as a white patch before the orange anvil
    - Left as it is (the author, 2026-12-28): in some storms the bright snow behind the dark tower looks like a smooth ball, by calculation in 5 to 8 of 21, only from the rear left and from about 20:35. Strands would only ripple it, the round edge is the tower itself. May come back in stage 4a
    - Small clouds at dusk, **accepted by the author on 2026-12-28** (`draft/small-clouds-dusk`, `tops` 0.8): from just after 20:35 to 20:45 their tops lose most of the light from above and the rest takes the color of the sky, so that a small cloud before the dark tower no longer looks like a hole
    - The field under the storm keeps the light it has in all accepted pictures (`lowSun.stripOnField` 0.35). `main` had 0.12 since 2026-12-26, which would have darkened it without a conflict when joined. The author was told on 2026-12-28
  - **End of the stage** on `draft/stage-2-end`: `draft/evening` a10d511 joined with `main`, six new golden pictures approved by the author on 2026-12-28. All tests passed on 8adef13 on 2026-12-28: 1501 unit tests and 112 browser tests, none skipped. The author looked at the finished version the same day, and it was joined with `main`
    - Flashes are counted as WCAG 2.3.1 does, **decided by the author on 2026-12-28**: a flash is a rise and a fall of 10% of white each, at most three a second. Before, 10% on one side of the dip between two strokes was the limit. The lightning stays as it is. Measured: at most two a second in 36 views of the running game (3.5 and 12 km) and in 566 views stepped by hand of about 65 of the strongest flashes of seeds 1, 42 and 9, most from 1.5 and 3 km. The smaller side of the deepest dip is 9.0% in the glow of cloud and rain and 10.3% in the bright line of a strike, on about 0.2% of the picture. There is no reserve left: more glow, contrast or `flashLight.ripple` needs a new count. Not checked: closer than 1.5 km, other seeds, wrapped and overcast days, red flashes
    - Short timing of 6b447fc (M4 Max, Chromium, 1728x1117, usual look with 720 rows, ratio 1.5): 4.9 to 5.8 ms in four views with the storm paused, no measurable price of the last changes or of a burning flash (scatter 0.2 ms). With the storm running no frame over 10.5 ms in a window at 120 pictures a second and none over 16.8 ms at 60. The starting point for stage 3 on the processor: about 2.9 ms per frame at 120 pictures a second for the page with the storm thread, of it 2.1 ms on the main thread; compare only at the same rate. Numbers: `.scratch/performance/2026-12-28-end-of-stage-2.md`
  - **Safari 27.3.1** checked on 2026-12-28 on this Mac (2f4e2e9): runs with WebGPU without errors, same picture as Chrome in seven views, keeps 60 pictures a second in the usual look, with single longer frames up to 46 ms. The cloud takes mostly 25 to 45% longer on the card than in Chrome (one short measurement each). The slow first visit is a point of stage 6
  - **Old failing tests:** all 26 pass on `draft/evening` (2f4e2e9). 25 were out of date since the new form and are corrected without a wider limit. One found a true fault: about 5% of the flashes began in the open air between shelf and anvil. Repaired, agreed by the author on 2026-12-28: the start moves toward the tower until it is in the cloud; number, time and strength of the flashes stay. In 70 views no line in clear air was found before the repair either, only the light came from the wrong place
    - Flashes measured for the safety limit (WCAG 2.3.1) at 20:30 and 21:00: largest change between two strokes 0.095 of white (limit 0.10), at most 3 in a second (allowed: 3). Eight of the 84 moved flashes were measured; repeated on the final version, see the end of the stage above
    - Left as it is: the far end of about 5% of the flashes leaves the cloud, not seen in 40 views
  - **Rays of the low sun: not made,** agreed with the author on 2026-12-28. The storm throws one wide soft shadow, which the game draws; a fan of rays would be invented
  - **Bands of cloud toward the storm: put off by the author on 2026-12-28** after two sketches. Near sunset they are short, hardly seen from afar and dark near the storm; below the anvil they look pasted on. Price by a guess 0.2 to 0.6 ms, up to 1 ms with a band overhead. If they come back: one band by day first, seen from the south, without a shadow
- [x] 2.35 Wheat near the horizon without the trembling dots: single blades end at 120 m and have the color of the field
- [x] 2.37 One tool for looking at the picture, agreed with the author on 2026-12-27: `bun run look help`, section 2.37 of `SPEC.md`
  - It takes the place of more than ten scripts outside the repository: pictures of named views, a sheet "now / after", the trembling of a place, the private memory of the shaders, the time of a frame
  - Few clear commands with the same parameters, so that an agent need not learn them anew. No new dependency: Playwright is there
- [ ] 2.36 Sharpness and format of the picture, agreed with the author on 2026-12-26, after the soft rim of the anvil. From his notes on the speed of WebGPU
  - [x] A pixel ratio of 1.5 on Retina screens is the default, 2 stays as a choice in the panel. Decided by the author on 2026-12-27 after a look in motion. The gain is not measured yet
  - Measure the frame at the full and at half the scale. It shows how much a lower sharpness can save at all
  - **Option for later, not a task of stage 2** (the author, 2026-12-28): the lighter color format `rg11b10ufloat` (`outputBufferType`) instead of `rgba16float`, half the data per pixel. From reading the code, not measured: possible for the main picture (`passes.ts`) and the pictures of the footage look (`footage.ts`), not for the buffers of the cloud, which need the transparency. Little gain expected, since the picture has 720 rows and most time goes into the rays. Risk: bands in the smooth sky at dusk. Not every card can draw into it, so the present format stays as a fallback

Proposed shares, no statistics were found: about half usual days with haze, a quarter with a tornado in rain, the rest clear and overcast in equal parts. Put off: dust, smoke; night has a stage of its own. The first drafts are on the branch `draft/sky-kinds`.

### Stage 3. Chase prototype

- [ ] **Before the stage begins** (the author, 2026-12-28): a new design of the control panel. It is not clear how to use it, and the sliders for the time of the storm and of the day are too small. The visual designer draws several sketches after best practice, the author chooses, then a developer builds it
  - Chosen by the author on 2026-12-28 from four sketches: the player (A), two wide bars at the bottom for the time of the storm and of the day, together with the cards of beautiful moments (from C). The player has to be lower and its controls smaller
  - Second round, the same day: the lowest version A2, 54 px high, hours written on the bars, all buttons in one line, nothing at the top. The author keeps the two bars close together, without a gap, and the six cards (Tornado by day, Tornado in gold, Last light, The whole storm, Under the anvil, Storm at sunset). He proposed a floating bar
  - **Final choice of the author, 2026-12-28:** A2 as a floating bar, 12 px from the edge, centered and at most 1720 px wide on a wide screen. The cards are plain shortcuts: once somebody moves the time or flies away, the card is simply not marked any more, without "Changed, go back". The bars need not light up under the pointer. Built on the branch `draft/panel`; the author tries it with the live storm before it goes to the public page
  - The page opens with the camera at eye level, not 25 m up in the air (the author, 2026-12-28)
  - Open: the style of the player (colors, type, icons, lines). The author named https://ilyabirman.net/superpedestrian/ for ideas, its graphics are minimalist. Place, size and order of the floating bar stay
  - Direction of the author for the style, 2026-12-28: the two bars stay as built, only a little lower; black ground; the shapes of the buttons show only on hover; the play button keeps its round shape, but as a disc a few tones lighter than the ground instead of a bright one. The designer works it out
  - Remarks of the author on the sketch, 2026-12-28: a marked card keeps an outline all around; the sunset is an icon on the bar of the day; a chosen button shows its outline, no yellow line below; "Show controls" is half transparent and less bright, it is technical
  - Second look of the author, 2026-12-28: the handle of the storm bar becomes a triangle; "Show controls" is quiet from the first moment, also for newcomers. Not objected to and being built: bars of 18 px, a gray outline for a chosen button, the sign of the sunset with its time on hover. The play sign of the loading gets a cleaner tip, signs at 85%
  - Chosen by the author, 2026-12-28: the handle of the storm bar is a white triangle above the bar, pointing down, without a line; "Show controls" has a ground of 45% and text of 82%, on a bright sky it is harder to read, which is accepted
  - **Accepted by the author in the game on 2026-12-28** (branch `draft/panel`, 64332be): the player in its new style, the start at eye level with the player hidden, and the horizon without the dark line. On `main` and on the public page since the same evening (2b1eb8e): 1558 unit tests and all 142 browser tests passed, the open player costs no measurable frame time. Not checked: Safari, a real phone, a slow network
  - The player is first of all a technical control. It does not belong to one family with the play sign of the camera, which is a part of the picture and changes with the look, also for the coming mode VHS 480 (the author, 2026-12-28)
  - Texts chosen by the author on 2026-12-28 after the meteorologist's advice: "Storm starts to spin" and later "Storm spins up again", "Tornado may form soon", "Tornado 1 growing", "at its peak", "weakening", "Tornado thins to a rope", "Storm regroups" between two cycles, "No tornado this time", "Storm is dying out". Light: Afternoon, Evening from 17:30, Golden light from 20:00, Dusk after sunset, Night
- [x] The cards of "Moments" are closed when the player opens, the visitor opens them with the button (the author, 2026-12-29)
- [x] W, A, S and D move only level, along the heading of the camera, wherever it looks up or down. The height changes only with E and Q, so the viewer stays at eye level until E is pressed (the author, 2026-12-29)
- [x] A button "Storm viewer" in the settings of the player, tab Storm, ordered and accepted by the author on 2026-12-28. The viewer stays a page of its own
- [x] Repaired and accepted by the author on 2026-12-28 (`draft/horizon-line`, 3cfc0ed, joined into `draft/panel`): a dark line at the horizon while the camera moves against the light, seen at 20:00 from about 10 m up, gone when it stops. Also in the published version. It comes from the old picture of the cloud that is mixed into the new one (`Cloud.#join`)
- [ ] **Also before the stage** (the author, 2026-12-28): the loading looks like an old camera that begins to play. A blue background while the page loads, a play sign at the lower left, then a slightly trembling tape for a moment, and the sign goes away. The visual designer studies how MiniDV cameras did it and draws variants, the author chooses. It also answers the long first visit in Safari, see stage 6
  - Decided by the author on 2026-12-28: no text on the blue. It holds a pixel cassette, whose tape goes from reel to reel with the real steps of the loading, and the date of the camera (May 21 and the time of the game). The play sign is only a pixel triangle, without the word and without a black outline, and it blinks. When the storm appears, the date and the triangle stay a moment and go together
  - Later the same day: the cassette small and in the upper left corner, date and triangle smaller too. The page opens under the storm, at eye level
  - Idea of the author, 2026-12-28: instead of the cassette a progress bar of white rectangles, like the volume display of a camera, filled by the real steps of the loading. The designer draws both
  - 2026-12-28: triangle, date and row a little more transparent. The game opens with the player hidden, only "Show controls" is seen. Being built on `draft/panel` with the course of the pixels A6 (rows), which the author finds all right in the sketch, and the row beside the triangle, advised by the designer. The author judges both again in the game
  - **Accepted by the author in the game on 2026-12-28** (branch `draft/panel`, 6f53795): blue screen, row, date, pixels A6, then only the storm and "Show controls". Not on `main` yet, it goes there together with the new player
  - The start of the tape for the usual look is digital: the pixels are good, but must not spread as an even wave; the designer works on it. Trembling (B) is kept for the mode VHS 480, the author liked it (`docs/VHS.md`)
  - The usual look is nearest to HDV, HD video on MiniDV cassettes: sharper than MiniDV, no interlacing and no blocks. It stays so
- [ ] To decide at the beginning: is the rain behind the tower too heavy for a classic storm? The meteorologist estimates 3 to 10 mm/h, in strands 15 to 25, instead of 30 to 105. A change touches radar, rain and the way from behind, so it was left out of the look on 2026-12-28 (the author). Notes: `.scratch/meteorology/assessment-rear-foot.md`, `.scratch/chasing/review-rear-view.md`
- [ ] Generated flat map of 64×64 km, new for every run, with a one-mile road grid and three surface types
- [ ] Vehicle on Rapier: traction, crosswind, rollover
  - Try Rapier in a worker of its own, and measure what it saves and how much later the vehicle answers
  - Only near the tornado does the wind wake the solid objects of the physics, to save time. The truck feels the wind everywhere (from the opinion of the graphics engineer, 2026-12-27)
- [ ] Radar with delay and signal loss
- [ ] The storm from stage 1 as simple shapes
- [ ] Relief of the ground without more triangles (bump mapping) for bare soil, stubble, rows, roads and ditches, when these come with the map. For wheat, walls of stalks in the material of the ground were tried on the branch `draft/ground-relief`: they are only for the look, save no time, and move more at 15 to 50 m
- [ ] Rough filming and run scoring
- [ ] Measure the CPU time of the radar and of the vehicle as soon as they run. Rule agreed with the author on 2026-12-26: calculations stay in TypeScript; one that takes more than 1 to 2 ms a frame, or keeps its thread from staying ahead, is moved to Rust as WASM, only that one, and its results are compared with the old ones

**Done when** at least three out of five players start a second run on their own and can explain why the previous one succeeded or failed.

**Open questions,** marked by the author on 2026-12-26. Nothing here is decided; the proposals come from the draft of the task list. They have to be answered before the tasks they touch begin.

- [ ] **Which storms does a player get?** On the usual day only 24% of 400 storms have a tornado within 30 minutes, so most first runs would be empty. Proposal: a fixed list for the prototype, two runs with a tornado, one without, then by chance
- [ ] **A short debrief already in this stage?** It is planned for stage 4, but "Done when" asks that players can explain their run. Proposal: a plain one here, the full one in stage 4
- [ ] **Photos or film?** Proposal: single photos here, film later
- [ ] **Who are the five players, and on which computer?** Proposal: people who have not seen the game, on the M4 Max, because the speed on other computers is not measured
- [ ] **How does the wind roll the truck over or loft it?** By the numbers in section 7 of `SPEC.md` it only slides on wet roads: tipping needs a friction of about 0.89, wet asphalt has 0.6. It needs a lift force with a source, which the specification does not have

### Stage 4. Complete run

- [ ] The other layers of the generated map: relief, creeks, towns, trees
- [ ] Water towers as landmarks, placed where they are seen well: a ball on a thin stem and an old "tin can" for a village (chosen by the author on 2026-12-25). Put off: a wide flat tank on legs and on a column
- [ ] From `docs/KANSAS_REFERENCE.md`, accepted by the author on 2026-12-25:
  - Wheat fields differ from one another: green, green-gold and a few nearly golden, each field of one color. Done in task 2.17.
  - Dust over bare soil takes the color of the soil below: gray-brown for the common Harney silt loam (about `#6E5D4B` dry), reddish where the soil is reddish, as in photos K02 and K10. The accepted dust of the tornado stays.
  - Barns white or weathered gray, not red.
  - Before the storm it is warm, and the wind grows toward it instead of falling calm.
  - Dickcissel and meadowlark from the fences, crickets in the evening, no cicadas. Sirens only in towns, louder and fainter with the wind.
- [ ] From the same reference, to choose from when the map is built:
  - Low terraces across the slopes and green waterways down them, seen as soft lines in the crop.
  - Straight pale gravel road, shallow grassy ditch, taller grass there than in the pasture, wire fence, poles with one crossarm on one side.
  - Trees only along creeks and at farms. A town is seen first by its white elevator, then by the water tower.
  - No tall corn, no walls of sunflowers.
- [ ] The storm from stage 2 and the chase from stage 3 in one scene
- [ ] Cab, windows, rain, hail, damage
- [ ] Forecast before departure and debrief afterward
- [ ] Sound: wind, thunder, hail, engine, two-way radio
- [ ] Stage 4 models: pickup, buildings, poles, signs, trees, Credits screen
  - Shadows of the sun for them: 2 to 3 cascades, the far ones not in every frame. At most 300 to 500 separate objects in a frame, a rule of thumb from the author's notes, not measured by us
  - Models that repeat are drawn together from the start (`InstancedMesh`, `BatchedMesh`): houses, poles, signs, trees. KTX2 textures only if measurements show that memory is short, see `docs/ASSETS.md`. Agreed with the author on 2026-12-26

**Done when** a run can be played from forecast to debrief, holds 60 FPS on the target GPU, and downloads no more than 50 MB before the start.

### Stage 4a. Night

Taken out of stage 2 by the author on 2026-12-28: for now the chase is by day and in the evening. Its place after stage 4 was chosen by the author the same day: by then the car, the roads and the towns are there, and at night their lights matter as much as the sky. It is called 4a so that the numbers of the later stages stay. It begins only after the author's word.

- [x] Calculations and data of moon, planets and stars, with tests, joined on `draft/evening`. Nothing is drawn, the picture does not change
- [ ] **Moon,** a wish of the author of 2026-12-27. Today everything falls to black after dusk. The author moved the day of the game from 24 to 21 May 2016, a full moon: it rises at about 20:40 in the southeast and stands 13° high at 22:00, 29° at 24:00 (JPL Horizons for the place of the viewer; the center of the Earth gives 1° more). The change goes into `src/config/sky.ts` on `draft/footage`. Decided by the author on 2026-12-28 from a sketch:
  - Color of the night "a little bluer": sky and cloud with a mean chroma of about 11 in CIELAB (silver has 6, at 16 it looks like the blue night of films). The field stays gray
  - The moon has its true size. Contrast after the corrections of the meteorologist, relative luminance with white = 100%: rim of the anvil 21 to 28 at the moon, 12 to 15 at 10° from it, 7 to 9 at 20 to 30°, 2 to 5° wide and uneven; sky 5, at the horizon 7.5; glow beside the disc 12 to 15; dark storm 1.3 to 1.5, funnel 1.0 to 1.5. The rim is about half as bright as in nature, on purpose: lightning stays the brightest thing at night
  - Answer of the graphics engineer of 2026-12-28, from the code and by calculation: at night the moon can take the place of the sun in the light of cloud, field and shadows, unseen while neither gives direct light; a frame should cost about the same, to be measured. Twilight and moon together need a second sky table. A flash on the cloud can rise from 14 to 28 to 33% of white if the light between its strokes drops less (`flashLight.ripple` from 0.30 to about 0.20), because the drop must stay under 10% of white on its smaller side (WCAG 2.3.1). To be counted again over the picture with the moon in it
- [ ] Stars and planets of that night are a wish of the author of 2026-12-28. Calculated by the astronomer on 2026-12-28 from the author's research: Mars stands 6° from the moon, Saturn and Antares about 10°, Jupiter in the southwest; no Milky Way. Proposed: stars down to magnitude 3.5, about 75 in the whole sky, more than a usual camera of 2016 shows. The storm hides them. Source of the stars: a small table from Wikidata (CC0), agreed by the author on 2026-12-28, each star checked against a second source. The Yale catalog was left out, because its archive allows only scientific use. The limit, magnitude 3.5 or 3.0 (about 40 stars), is chosen in the game. Table, formulas for moon and planets, the rule which stars are seen, and values for tests are ready in `.scratch/astronomy/` (`sky-data.md`, `data/stars.csv`)
- [ ] Drawing in steps, each looked at by the author (proposed, not agreed yet): 1 height of the sun apart from the direction of the light, 2 night sky and passage from dusk without a black gap, 3 light of the moon on storm and field, 4 disc and glow, 5 stars and planets, 6 brighter flashes. Moon for 2000 to 2050, planets only for 20 to 23 May 2016, 240 stars of an evening in May
- [ ] First of all: does the light of the moon fit into the private memory of the cloud shader? About 600 of 8192 bytes are free
- [ ] To propose before the stage begins: headlights and lights of farms and towns, how roads and danger are seen at night, whether a run may begin at night

**Done when** the author has accepted the evening running into the night in motion, flashes stay within the limits of WCAG 2.3.1, and the night does not take more time for a frame than the day.

### Stage 5. Full game

- [ ] Multiple storms, busts, repeat tornadoes
- [ ] Probes, building destruction, debris on roads
- [ ] Money, equipment, journal of phenomena
- [ ] At least 10 historical days and a day generator
- [ ] Easter egg: flying cow, see `docs/ASSETS.md`, section 8

**Done when** five runs in a row require different decisions and memory does not grow from run to run.

### Stage 6. Release

- [ ] Tutorial and "Mentor" mode
- [ ] Two quality levels. Moved here from stage 2 by the author on 2026-12-25, so as not to optimize too early. Agreed for the simple one: a ray of the cloud for 4×4 pixels instead of 3×3 on a usual screen. Measured on the M4 Max at 1080p, 1.5 km from a tornado: 4×4 saves about 1.5 ms, longer steps in the funnel and the wall cloud 0.9 ms, no two smallest sizes of lumps 0.8 ms, fewer steps toward the sun nothing. Then also the automatic choice of the resolution of the cloud when a frame does not fit
- [ ] Sharpness of the picture on Retina screens (`maxPixelRatio`), agreed with the author on 2026-12-26:
  - 1.5 is the default since 2026-12-27, with 44% fewer pixels than 2, which stays as a choice, see 2.36
  - Measure at 2 and at 1.5 on the MacBook Air
- [ ] Optional, not needed for now (the author, 2026-12-26): the sharpness changes by itself. 1.5 by default, a step lower after some seconds of frames above 16.7 ms, one step at a time and rarely, because every change makes the cloud gather its frames anew
- [ ] Measure what the layers of transparency cost on Apple GPUs. The scene already goes into one pass
- [ ] Try numbers of 16 bits (`f16`) in the shaders of the cloud. First a small test: does three.js offer it from TSL, is the precision enough over kilometers, and what does it save
- [ ] Optional, for weak computers: draw the far storm into a panorama and renew a part of it in each frame. A large change
- [ ] Optional: temporal upscaling of the whole frame (`TAAUNode`). Not now, because wheat in the wind may leave trails or tremble
- [ ] Full timing of the frame: all views, both looks, pixel ratio 1.5 and 2, a running storm, and the flashes against the safety limit. Moved here from the end of stage 2 by the author on 2026-12-28; there a short one is made, four views and 20 to 25 flashes
- [ ] First visit in Safari. Measured on 2026-12-28 in Safari 27.3.1 on the M4 Max (draft/evening 2f4e2e9): 17 to 18 s until the storm appears while the shaders are compiled, the page stands still and says nothing; later visits 2.3 to 2.6 s. In Chrome 3 s, then one standstill of 4.6 s. Small: a message before the work begins. Medium: compile in the background, so that the page stays alive. Proposed for this stage, the author has not decided yet
  - Done on the branch `draft/boot-signals` (8882871) on 2026-12-28, for the loading screen before stage 3: the shaders are built in the background. First visit until the storm is shown: Chrome 3.1 s and all pauses together 0.6 s instead of 7.4 s; the engine of Safari 4.2 s instead of 7 s, and the page is free then instead of after 18 s. Not checked: the Safari app itself, other computers, a slow network. Numbers: `.scratch/performance/2026-12-28-first-visit.md`
- [ ] Shorter preparation of a run. Measured on 2026-12-26 on the M4 Max in Node 24, other work running: about 1 s, of it 0.4 s for the cloud and 0.5 s for the small cumulus, while one second of the storm takes about 1 ms. First two threads and a cleaner inner loop, Rust only if that is not enough. A trial with the noise of the cloud gave the same bytes: 115 to 119 ms now, 90 to 92 ms in cleaner TypeScript, 31 to 32 ms in Rust. Rust ran natively, so WASM in a browser is not measured and is probably slower than that
- [ ] A known fault of the cloud, left by the author on 2026-12-26: a dull patch with a hard edge on the tower at 19:40 (seed 1, 1400 s). It is a real hollow, up to 550 m deep, beside the clear slot, seen only from some places. To fill it, the lumps there have to be lower, which changes the accepted outline of the tower. See task 2.25 in `SPEC.md`
- [ ] Option, put off by the author on 2026-12-28 before it was built: the storm viewer as a map over the whole game, with the same storm at the same moment, opened by a quiet button and a key. Not to be begun without the author's word. Everything needed is only on the author's computer: sketch `.scratch/design/storm-map/sheet.png`, remarks of the storm chaser `.scratch/chasing/review-storm-map.md`, way and cost `.scratch/performance/2026-12-28-map-over-game.md` (drawn by the graphics card about 0.1 ms per picture, the field can rest meanwhile)
  - Remarks of the meteorologist: a cone that widens to 4-5 km in 30 minutes instead of a straight arrow, and it moves the storm, not the tornado; "Velocity" instead of "Rotation"; light rain from 20 dBZ, hail likely from 60; north, and a note that the map has no delay
- [ ] A VHS mode, the picture as from a camcorder of the nineties, also as a setting for weak computers. Put off by the author on 2026-12-26, so as not to get lost in details; he can take it up earlier. The look is agreed, and everything needed is in `docs/VHS.md`
- [ ] Settings for quality, controls, subtitles, and camera shake
- [ ] "Storm of the day" and a leaderboard
- [ ] Attribution of data and model authors
- [ ] Testing in Chrome, Edge, Safari, and Firefox

**Done when** a beginner completes the first run without outside hints and understands what happened in it.

### Checks outside the stages

Taken out of stage 2 by the author on 2026-12-26. They go on beside the work, and no stage waits for them. Until there are results, they are reported as not checked.

- [ ] **Speed on the other Macs:** MacBook Air M2, MacBook Air M5 and the 16-inch MacBook Pro of 2019. The author opens the page with `?benchmark` on each, plugged in, and passes on the reports. The target GPU, close to an RTX 3060, waits for such a computer
- [ ] **People who know storms:** they should recognize the base, wall cloud, RFD, and rain core in screenshots in at least 8 cases out of 10. The 10 pictures and a draft of a post for storm chasers are prepared. Only the author publishes it, and he decides when

If a result is bad, the correction becomes a task of its own, and the author decides when it is done.

## How the agent works

The code is written by an agent in Claude Code. The author accepts the stages, decides the fate of the concept, and checks what the agent cannot see.

**The agent stops and waits for a decision**

- at the end of every stage and at both decision points in the diagram;
- if a calculation disagrees with the reference and the cause has not been found;
- before changing a library, a data license, or the rules of the game;
- before buying models, sounds, or paid services.

**Only a human checks**

- speed on a real GPU: the agent prepares the benchmark scene, the author takes the numbers;
- whether the sky looks like a real storm;
- whether the game is fun to play.

**What is in the repository package**

- `CLAUDE.md`: rules for the agent's work;
- `docs/PLAN.md`: this plan;
- `docs/SPEC.md`: formulas, interfaces, initial values, and tasks for stages 0 to 2;
- `docs/ASSETS.md`: list of models, licenses, and preparation;
- `reference/`: the reference calculation of the atmosphere and precipitation, `golden.json` for tests.

The agent breaks down the tasks of stages 2–6 itself when it reaches each stage, and shows the list before starting work. If the plan and `SPEC.md` disagree, the formulas and numbers in `SPEC.md` are correct.

## Risks

The biggest risk is that the volumetric storm will not fit into the frame budget. That is why it is tested in stage 2, before work on the map.

| Risk | How we will notice | What we do |
| --- | --- | --- |
| The sky is too heavy | The cloud takes more than 7 ms | Lower the resolution, prerender the distant layers into a panorama |
| `WebGPURenderer` is [still experimental](https://threejs.org/manual/en/webgpurenderer) | Errors after an update or in a particular browser | Pin the version, compare screenshots, keep a fallback mode |
| Realism makes the game boring | Players wait more than three minutes with no decisions to make | Speed up the waiting, add a second storm, but do not change the physics |
| The rules are unclear to a beginner | The player cannot explain a failure | Run debrief, partner, journal |
| The hook and rain look implausible | The radar does not resemble real images | Tune the precipitation source against several well-known storms |
| Too few differences from OUTBRK | Players compare us unfavorably | Emphasize launching from a link, short runs, and visible meteorology |

[OUTBRK](https://store.steampowered.com/app/1107320/OUTBRK/) already offers a 625 km² map, scenarios based on real weather, and co-op play. At the same time, it asks for 60 GB of disk space and a GTX 970 or better. Competing with it on the amount of content is not worthwhile.

## What still needs deciding

- [ ] How many hours a week are available for checks and decisions? The timeline depends on this.
- [x] Which computer do we measure speed on? For now on Macs: M4 Max, MacBook Air M2, MacBook Air M5, and MacBook Pro 16 of 2019 (Intel). A computer close to an RTX 3060 is still to be found.
- [ ] Should the first release be in English, Russian, or both languages?
- [ ] Is this a personal project or a commercial one? The licenses for models and sounds depend on the answer.
- [ ] Which people who know storms will look at the sky prototype? The author knows no meteorologists, so storm chasers on a forum are asked, see "Checks outside the stages" and section 10 of `SPEC.md`.
- [ ] What is the game called?
- [ ] Where do we keep the model source files: Git LFS or separate storage?

## Sources

**Meteorology**

- [NOAA SPC: the STP index](https://www.spc.noaa.gov/exper/soundings/help/stp.html)
- [NOAA SPC: Bunkers storm motion](https://spc.noaa.gov/exper/soundings/help/vectors.html)
- [NOAA: wind profile and tornado occurrence, share of supercells without tornadoes](https://repository.library.noaa.gov/view/noaa/48433/noaa_48433_DS1.pdf)
- [The visible funnel and the condensation surface](https://ojs.library.okstate.edu/osu/index.php/OAS/article/view/5104/4773)
- [NOAA ROC: NEXRAD scan modes](https://www.roc.noaa.gov/public-documents/operations-branch/VCP_Info_Sheet.pdf)
- [Iowa State sounding archive](https://mesonet.agron.iastate.edu/archive/raob)

**Map data**

- [Google Map Tiles policies](https://developers.google.com/maps/documentation/tile/policies)
- [USGS 3DEP](https://registry.opendata.aws/usgs-lidar/), [USDA NAIP](https://registry.opendata.aws/naip), [USDA Cropland Data Layer](https://www.nass.usda.gov/Research_and_Science/Cropland/SARS1a.php)
- [OpenStreetMap license](https://www.openstreetmap.org/copyright)

**Technology and market**

- [three.js: WebGPURenderer](https://threejs.org/manual/en/webgpurenderer)
- [Rapier: builds and repeatability](https://app.unpkg.com/@dimforge/rapier3d@0.17.3/files/README.md)
- [@takram/three-clouds](https://cdn.jsdelivr.net/npm/@takram/three-clouds@0.7.4/README.md)
- [OUTBRK on Steam](https://store.steampowered.com/app/1107320/OUTBRK/)

The Weisman and Klemp profile was checked against [a paper containing its formulas](https://arxiv.org/pdf/2004.11636). Temperature matched. So did moisture: the exponent is 5/4, and 3/4 is the factor in front of it. The code of the CM1 and ARPS models has the same formula; the original paper of 1982 was not available to read.

The Burgers–Rott and Rankine formulas, first taken from memory, were checked in stage 1 and matched: [both profiles](https://ams.confex.com/ams/pdfpapers/141522.pdf), [the cyclostrophic pressure and the central deficit `rho * vm²` of a Rankine vortex](https://ams.confex.com/ams/27SLS/webprogram/Handout/Paper252343/sls27conf_4-7nov2014.pdf), [the condition for the funnel](https://ntrs.nasa.gov/citations/19770021749). The central deficit of a Burgers–Rott vortex, `1.702 * rho * vm²`, is our own integral; the root of 1.702 is the 30% between the two touchdown speeds. The original papers of Burgers (1948) and Rott (1958) were not read.
