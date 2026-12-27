# Tornado chasing game

A browser semi-simulator: TypeScript, three.js (WebGPU), Rapier. The weather is computed from meteorological formulas.

Before starting work, read `docs/PLAN.md` (what and why) and `docs/SPEC.md` (formulas, interfaces, tasks). Before any work with models, read `docs/ASSETS.md`. If the numbers in the plan and the spec disagree, `SPEC.md` is correct.

## Workflow

- Do one stage at a time. Agreed tasks of a stage may run in parallel if they do not change the same code. One task means a branch, tests, and a short description of the result.
- Stop at the end of a stage. List the completion criteria, the result for each one, and what the author needs to check. Start the next stage only after the author agrees.
- For stages 2–6, propose a task list first and wait for agreement.
- Only the author closes the two decision points in the plan.

## Delegation

- The main thread hands out the work, looks at the results, and talks to the author. Subagents do the work: code, investigations, screenshots, before/after sheets. A subagent does not start other subagents.
- Investigate in parallel where it saves time: separate faults, or independent suspicions about one fault, go to several subagents at once. Each one proves or rules out its own suspicion by experiment.
- A subagent that changes code gets its own worktree and branch. One of them joins the changes, and the joined version is checked again.
- Only one subagent measures frame time. Nobody else uses the graphics card during that time.
- The advisers (meteorologist, geographer, storm chaser) know nothing about the code. Their opinion goes to the author first and becomes work only when the author decides so.
- Look and form are chosen step by step: a sheet, the author's decision, the next step. Parallel work does not run ahead of these decisions.

## Stop and ask if

- a calculation disagrees with `reference/golden.json` and the cause has not been found. Do not change the reference or widen the tolerance to make a test pass;
- a new dependency, a different library, or a different data license is needed;
- a change alters the rules of the game;
- paid models, sounds, or services are needed.

## Code rules

- `atmosphere` and `storm` do not import three.js, the DOM, or Rapier. They run in tests without a browser.
- SI units. Wind: `u` is east, `v` is north. three.js scene: `x` is east, `y` is up, `z` = minus north. Only `render` does the conversion.
- `Math.random` and system time are forbidden in the simulation. Randomness comes from a seeded generator.
- Write shaders in TSL. `ShaderMaterial`, `onBeforeCompile`, and `EffectComposer` do not work with `WebGPURenderer`.
- Physical constant: cite the source in a comment. Tuned value: mark it `TUNE` and keep it in `config`.
- Dependency versions are pinned without `^`. Updating them is a separate task.

## Honest reporting

- Do not write "60 FPS", "looks realistic", or "fun to play" based on a check done without a GPU and a human. Write what was checked, how, and what remains.
- Record physics simplifications in `docs/SIMPLIFICATIONS.md`.

## Data

- Do not download, trace, or transfer anything from Google Maps.
- Keep OpenStreetMap data in a separate file with ODbL attribution. Maintain the list of sources in `docs/ATTRIBUTION.md`.
- Do not put raw geodata in git. Keep the download script and checksums.
- Take models only from `docs/ASSETS.md` or with the author's consent. Each one needs an entry in `assets/manifest.json`. The author downloads the Sketchfab files.
