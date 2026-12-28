# Models

Candidate models, licenses, and preparation. Terms were checked on 2026-12-24 against the source pages and APIs. The models themselves have not been downloaded yet: topology, UVs, and close-up appearance have not been checked.

## 1. Rules

- Use CC0 and CC BY 4.0 only. Do not use NC, ND, "Editorial", "Standard", or models with no stated license.
- Before downloading, open the model page and check the license again. The author may have changed it.
- Avoid real brands, logos, and recognizable vehicles. A model license gives no rights to the brand.
- If the author's description forbids use with AI, do not use the model.
- Every model needs an entry in `assets/manifest.json` (section 6). Without an entry it does not go into the game.
- CC BY requires the author, a link, the license, and a note about changes. The Credits screen shows all of these.

## 2. Who downloads

Sketchfab serves files only to signed-in users. The project author downloads them and puts them in `assets-src/sketchfab/<uid>/`, preferably as glTF. The agent does not create accounts or enter passwords.

Poly Haven and the NVIDIA dataset are available without signing in. The script `tools/assets/fetch.ts`, run with Bun, downloads them from a list. Do not download the whole NVIDIA dataset: it is 506 GB.

## 3. List

Priority: **A** is needed in stage 4, **B** in stage 5.

### Sketchfab, CC BY 4.0

Link: `https://sketchfab.com/3d-models/<uid>`.

| What | Title and author | uid | Faces, thousands | Notes |
| --- | --- | --- | --- | --- |
| A. Player vehicle | Lightbody Lifted '85, Daniel Zhabotinsky | `67beae18c3d24be68f9c8f0ec382d8e3` | 37 | Fictional pickup with an interior. 8 materials, 21 textures. Check that the wheels are separate |
| A. Grain elevator | XPlane Headwind Grainland Ft Scott, KS Elevator, headwindh | `1e08ba699f544bb7809126e99a53df46` | 10 | A complex in Kansas. One texture; needs our own concrete material up close |
| A. Small house | House: "Fleetwood" (Design 50), AleixoAlonso | `bd4f4d5b7fca476cb7d260a605192bc2` | 27 | A 1950s prefabricated home that suits the area. 11 materials |
| A. Large house | American House, AleixoAlonso | `798ffaeadacf4e08a2665785422fb45d` | 42 | 19 materials and 50 textures, must be merged. Remove the kitchen inside |
| A. Metal shed | Metal Storage Building, jimbogies | `2f48782f3c924079a2554113e086b539` | 16 | 10 materials |
| A. Utility poles | Powe Poles (spelled this way on the site), Gunnar Correa | `cbc37f2a61a9416eaa33aad157507670` | 4 | Wood, concrete, transformers. We draw the wires ourselves |
| A. Road signs | Road Signs, FrodoUndead | `c39bf97110494b5db3de84165211f592` | 14 for the whole set | 47 signs. Do not carry over town names |
| A. Trees | Cottonwood Tree Pack, Jagobo | `c1de6e55a7f541639f750b6467ac24f3` | 81 for five trees | Autumn leaves, recolor for May. Needs simplified levels |
| B. Roof instruments | Vehicle mesonets, Kewl_Floppa | `2fb71c228e114496bfb32ee408451b99` | 30 | Two sensor racks, no vehicle. They mount on the pickup |
| B. Other vehicles | Generic passenger car pack, Comrade1280 | `20f9af9b8a404d5cb022ac6fe87f21f5` | 6–8 per car | No brands. 41 materials, must be merged |
| A. Water tower | Generic Water Tower, Lex713 | `2a3963db4c1a41b2be7efccccdb0e597` | 9 per tower | The old "tin can" for a village. Use only the mesh, with our own paint: of its 4 skins two carry marks of real companies. Needed in stage 4 |
| B. Pumpjack | Oil Pumpjack - Animated, Felnev | `7c5fdd845bf54d3e80d954bd4b08c5b5` | 27 | Animated |
| B. Flying cow | Cow, Josué Boisvert, textures updated by Thunder | `99d333e3b4e4470a8d7d38436489c001` | 2.5 | No skeleton, one material. See section 8. Credit both people |
| B. Flying cow, fallback | Farm Cow Animated Dairy cattle, Rukh3D | `0e780cb5ab6d457198ded7d4e191a03e` | 9.5 | 5 animations. The author says "animated by me", so check who made the mesh before use |

### Poly Haven, CC0

Files: `https://api.polyhaven.com/files/<id>`, variant `gltf` → `1k`.

| What | id | Size with 1K textures |
| --- | --- | --- |
| A. Utility poles, fallback | `modular_electricity_poles` | 12.4 MB, 201 thousand faces for the set |
| A. Electrical box by the house | `utility_box_01` | 2.0 MB |
| B. Old tire | `old_tyre` | 2.2 MB |
| B. Fallen trunk | `dead_tree_trunk` | 4.8 MB, 102 thousand faces, simplify |
| B. Generator | `portable_generator` | 3.4 MB |
| B. Propane tank | `propane_tank` | 2.2 MB |
| B. Two-way radio | `vintage_radio_transceiver` | 6.3 MB |
| B. Laptop | `classic_laptop` | 2.2 MB |

Do not use Poly Haven trees and grass: they have 0.2 to 17 million faces. Do take ground, gravel, asphalt, and concrete textures from here; they are CC0 as well.

### NVIDIA SimReady Assets, CC BY 4.0

Address: `https://huggingface.co/datasets/nvidia/simready-assets`, one folder per model. Full listing: 3285 folders, with no complete cars, buildings, or outdoor vegetation.

| What | Folder | Mesh, MB | Textures, MB |
| --- | --- | --- | --- |
| A. Dashboard | `interiorPart_dashboard_panel_assembly_a01` | 10.8 | 32 |
| A. Instrument cluster | `interiorPart_dashboard_a01` | 5.0 | 435 |
| A. Steering wheel | `steeringSystem_steering_wheel_b01` | 15.7 | 416 |
| A. Seat | `interiorPart_bucket_seat_c01` | 69.9 | 407 |
| A. Tablet for the radar | `serviceTool_scanner_diagnosticTablet_a01` | 4.6 | 168 |
| B. Wood panel, debris | `misc_boards_wooden_a01` | 3.5 | 18 |
| B. Pallet | `pallet_wood_recycled_a05` | 0.9 | 14 |
| B. Drum | `drum_steel_a01` | 5.5 | 7 |
| B. Caged liquid tank | `ibcTank_a02` | 7.3 | 10 |
| B. Traffic cone | `construction_trafficCone_29inch_a01` | 1.0 | 15 |
| B. Jerry can | `tools_jerryCan_c01` | 2.0 | 2 |

The interior parts were made for different cars and will not fit the pickup as they are. Check the Lightbody interior first. If it is good enough for the cab view, take only the tablet from this dataset.

### Made in code

- grain bins: a parametric cylinder and cone;
- fences, gates, and wires along the roads;
- center-pivot irrigation: repeated spans;
- wheat, corn, grass, and hay bales;
- small debris: splinters, roofing sheets, straw.

**Water tower** (chosen by the project author on 2026-12-25):

- A ball on a thin stem with a flared foot (spheroid), like the one in Hays, Kansas, pale blue-green with dark letters. 500,000 gallons: tank 17.0 m wide, water 11.4 m deep ([CB&I](https://www.cbi.com/wp-content/uploads/2025/05/Waterspheroid_2025_digital.pdf)). Estimated from a photo of the tower in Hays, if its tank is 17 m wide: about 39 m high in all, stem 3 m, foot 6.5 m wide and 8 m high.
- The tank is a body of revolution with 48 sides, with a walkway, a ladder and the name of an invented town. Estimate: 2,000 to 2,500 faces near and 60 far away.

Put off by the project author on the same day, both with a wide flat tank and from the same description:

- On legs, for the main town. By the table of a maker, 500,000 gallons: tank 17.1 m wide, water 9.1 m deep, 6 legs ([Caldwell](https://caldwelltanks.com/tank_types/multi-column-elevated-storage-tank-leg)). Far away, where a leg is thinner than a pixel, the legs become one pale strip, or the tank seems to float.
- On a folded column, for a town on the horizon. 500,000 gallons: tank 17.4 m wide, water 9.8 m deep, column 9.1 m ([CB&I](https://www.cbi.com/wp-content/uploads/2025/02/Hydropillar_water_2021_v1.pdf)).

### Considered and rejected

| Source | Why |
| --- | --- |
| Megascans on Fab | Free, but standalone redistribution of the files is forbidden, and in a browser they are easy to download. The terms for a web game have not been confirmed |
| Quaternius, Kenney | The license fits, the style is cartoonish. Usable as placeholders |
| Vehicles of well-known chasers (Dominator, TIV) | Recognizable vehicles of real people |
| The most popular "Old wooden barn" on Sketchfab | Does not look like a Kansas building |

## 4. Budget

Initial targets, tagged `TUNE`.

| Group | Faces up close | Texture | Compressed size |
| --- | --- | --- | --- |
| Pickup with interior | up to 60 thousand | 2K body, 1K interior | up to 8 MB |
| House, shed, elevator | up to 15 thousand | 1K | up to 2 MB each |
| Tree | up to 5 thousand, an impostor farther away | 1K per set | up to 1.5 MB per set |
| Prop, debris | 0.5–5 thousand | 512 | up to 0.3 MB |

All stage 4 models together: up to 25 MB. Only what is visible at the start loads before the start. The number of materials matters more than the number of faces: no more than 2 for a building and 6 for the pickup.

Three levels of detail: 100%, about 30%, about 8%. Beyond 800 m, buildings and trees are drawn as impostors.

Buildings stand 200 m or more from the roads (`PLAN.md`, decisions), so the level of 100% is hardly ever needed for them: start from the one of about 30% and check it through the longest lens. The limits in the table stay as upper limits.

## 5. Preparation

Tool: `@gltf-transform/cli` 4.5.1 (MIT). The `optimize` command below was tested on a synthetic mesh, not on real models yet. Converting USD also needs Blender. Neither tool is part of the project yet: ask the project author for consent in task M.1.

```bash
bunx @gltf-transform/cli@4.5.1 inspect in.gltf
bunx @gltf-transform/cli@4.5.1 optimize in.gltf out.glb \
  --compress meshopt --texture-compress webp --texture-size 1024 --simplify-error 0.001
bunx @gltf-transform/cli@4.5.1 validate out.glb
```

1. **USD to glTF.** Import USD into headless Blender and export glTF. NVIDIA materials (`OmniPBR.mdl`) do not carry over to glTF. Rebuild them: `alb` is color, `nor` is normals, and `orm` holds occlusion, roughness, and metalness in the R, G, and B channels. Check the direction of the green normal channel on a test sphere.
2. **Scale.** Meters, `y` up, the lowest point at zero. The pickup is about 4.8 m long. The front of a vehicle faces minus `z`, which is north in the scene.
3. **Pickup nodes.** Names: `body`, `wheel_fl`, `wheel_fr`, `wheel_rl`, `wheel_rr`, `steering_wheel`, `glass_front`, `glass_side_*`, `wiper_*`, `lights_*`. Glass is separate because it carries drops and cracks.
4. **Cleanup.** Remove invisible parts, logos, and license plates. Merge materials into an atlas.
5. **Collisions.** Boxes or convex hulls. Do not use the model mesh for physics.
6. **Levels of detail.** Check the silhouette with screenshots from 50, 200, and 800 m.

WebP reduces the download, not the video memory. If measurements show that memory is short, switch to KTX2.

Only `render` loads the models. `vehicle` gets the collision shapes and wheel positions as plain numbers from `config`, so the dependency rules in `.oxlintrc.json` stay unchanged.

## 6. Entry in manifest.json

```json
{
  "id": "truck_player",
  "title": "Lightbody Lifted '85 - Low poly model",
  "author": "Daniel Zhabotinsky",
  "source": "https://sketchfab.com/3d-models/67beae18c3d24be68f9c8f0ec382d8e3",
  "license": "CC-BY-4.0",
  "licenseCheckedAt": "2026-12-24",
  "changes": "Mesh simplified, materials merged",
  "sourceSha256": "",
  "output": "public/models/truck_player.glb",
  "stage": 4
}
```

Source files live in `assets-src/` and do not go into regular git. The project author decides where to keep them: Git LFS or separate storage.

Finished files in `public/models/` go into regular git, not LFS. The GitHub Pages build would otherwise need an LFS checkout, or it would publish pointer files instead of models. Build model URLs from the Vite base path, because the site is served from `/stormchaser/`.

## 7. Tasks

| No. | Task | When | Done when |
| --- | --- | --- | --- |
| M.1 | Trial of the USD → glTF path on `misc_boards_wooden_a01` | Before stage 4 | The model in three.js matches the source thumbnail and is no larger than 0.3 MB. If the path does not work, ask the project author |
| M.2 | `manifest.json`, its check, and the Credits screen | Stage 4 | `bun run check` fails if a model has no entry or its license is not allowed |
| M.3 | Pickup: nodes, glass, collisions | Stage 4 | The wheels turn, the cab view has no holes, the budget is met |
| M.4 | Buildings, poles, signs, trees | Stage 4 | The 10×10 km scene stays within the frame budget in the benchmark report from the project author's machine |
| M.5 | Debris and rare objects | Stage 5 | 200 large pieces of debris at once stay within the budget |
| M.6 | Flying cow, section 8 | Stage 5; the debug button may come earlier | The debug button plays the fly-by, the cow never touches the vehicle, and the storm is identical with the cow on and off for the same seed |

## 8. Flying cow

An easter egg: during a close intercept a cow flies past the vehicle, lands in the field, gets up, and goes back to grazing. It is a joke, not physics. Record it in `docs/SIMPLIFICATIONS.md`.

### Why it is scripted

A 600 kg cow with a drag area of 2.4 m² falls at a terminal speed of about 67 m/s. The updraft from section 5 of `SPEC.md` peaks at `0.7 * vm`, which is 49 m/s for a 70 m/s tornado. In a trial with that wind model, a cow released at 15 m near the vortex hit the ground in 2–3 s, even with ten times the drag. So the path is prescribed, and the shared wind function is not changed for it.

A cow in orbit around the tornado is also too small to notice. With a 60° vertical field of view at 1080p, a 2.4 m cow is 2 pixels long at 1 km, 11 at 200 m, and 112 at 20 m. That is why it has to fly past the player.

### Path [TUNE]

- Trigger: the tornado is 100–300 m from the vehicle, the player can see that direction, and the cow has not appeared in this run. The chance is 1 in 8 runs.
- Start: the edge of the dust cloud, 15 m above the ground, so its appearance is hidden.
- Pass point: 20 m in front of the vehicle, 8 m above the ground. Never closer than 12 m to the vehicle.
- Flight: a ballistic arc with reduced gravity `g' = 3` m/s². For start `S`, pass point `P`, and time `T = distance / 33`:

```text
v0     = (P - S) / T,  then  v0.up += g' * T / 2
pos(t) = S + v0 * t,   then  pos.up -= g' * t² / 2
```

- From 150 m this takes 4.5 s, rises to about 20 m, and ends about 28 m past the pass point. Keep the landing point off the road and away from buildings.
- Landing: a puff of dust, a slide of 3–5 m, then the cow stands up and shakes. No injuries.

### Animation

1. **Rig.** The main model has no skeleton. Build a small one in Blender: spine, neck, head, two bones per leg, tail. The project author checks how it bends.
2. **Body.** Rotate the whole model at 0.4–0.7 turns per second around one tilted axis, with a slow wobble. Fast random tumbling is hard to read.
3. **Legs, head, and tail.** Drive each bone in code with a damped spring: about 1.2 Hz, damping ratio 0.25, limit ±50°. The input is the body's angular velocity and the relative wind.
4. **The joke.** Blend in slow running legs at about half strength. The face stays calm.
5. **After landing.** Three short clips: stand up, shake, graze.

### Sound

One long moo as the cow passes. At 33 m/s the Doppler shift raises the pitch by about 11% on approach and lowers it by 9% afterward. Use a CC0 recording.

### Code

- `game` decides when it happens and owns the path, `render` draws it, `audio` plays the moo. `atmosphere` and `storm` know nothing about the cow.
- Use a separate random stream derived from the seed, so the cow does not change the storm.
- Add a "Throw cow" button to the debug panel and an off switch to the settings.
- A sharp photo of the cow opens a journal entry but gives no points, so it does not affect the leaderboard.
