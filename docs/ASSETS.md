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

Sketchfab serves files only to signed-in users. Aleksei downloads them and puts them in `assets-src/sketchfab/<uid>/`, preferably as glTF. The agent does not create accounts or enter passwords.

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
| B. Water tower | Generic Water Tower, Lex713 | `2a3963db4c1a41b2be7efccccdb0e597` | 9 per tower | 4 skins. Remove the lettering if it is a brand |
| B. Pumpjack | Oil Pumpjack - Animated, Felnev | `7c5fdd845bf54d3e80d954bd4b08c5b5` | 27 | Animated |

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

## 5. Preparation

Tool: `@gltf-transform/cli` 4.5.1 (MIT). The `optimize` command below was tested on a synthetic mesh, not on real models yet. Converting USD also needs Blender. Neither tool is part of the project yet: ask Aleksei for consent in task M.1.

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

Source files live in `assets-src/` and do not go into regular git. Aleksei decides where to keep them: Git LFS or separate storage.

Finished files in `public/models/` go into regular git, not LFS. The GitHub Pages build would otherwise need an LFS checkout, or it would publish pointer files instead of models. Build model URLs from the Vite base path, because the site is served from `/stormchaser/`.

## 7. Tasks

| No. | Task | When | Done when |
| --- | --- | --- | --- |
| M.1 | Trial of the USD → glTF path on `misc_boards_wooden_a01` | Before stage 4 | The model in three.js matches the source thumbnail and is no larger than 0.3 MB. If the path does not work, ask Aleksei |
| M.2 | `manifest.json`, its check, and the Credits screen | Stage 4 | `bun run check` fails if a model has no entry or its license is not allowed |
| M.3 | Pickup: nodes, glass, collisions | Stage 4 | The wheels turn, the cab view has no holes, the budget is met |
| M.4 | Buildings, poles, signs, trees | Stage 4 | The 10×10 km scene stays within the frame budget in the benchmark report from Aleksei's machine |
| M.5 | Debris and rare objects | Stage 5 | 200 large pieces of debris at once stay within the budget |
