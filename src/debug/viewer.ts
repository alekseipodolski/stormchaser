import { generateSounding } from '../atmosphere/hodograph';
import { dayIndices } from '../atmosphere/indices';
import type { DayIndices, Vec2 } from '../atmosphere/types';
import { viewer as config } from '../config/viewer';
import { dayWith } from '../game/run';
import type { RunSettings } from '../game/run';
import { Replay } from '../storm/replay';
import type { StormState } from '../storm/types';
import { element } from '../game/element';
import { LayerImage, layerScales } from './layers';
import type { Layer, Sampling } from './layers';
import { scaleFor, toGround, zoomAt } from './map-view';
import type { MapView } from './map-view';
import { dayFields, seedField } from './run-fields';
import { createStorm } from '../storm/storm';
import { drawMap, formatLength } from './storm-map';
import type { Marks } from './storm-map';
import {
  buildTimeline, formatTime, interestingStep, nextStart, nextTornadoSeed, previousStart, stepsPerSecond,
} from '../storm/timeline';
import { button, checkbox, choice, legend, timeSlider } from './viewer-controls';
import { describeDay, describePoint, describeRun, describeStorm, factList } from './viewer-readout';

/** `?viewer` opens the storm viewer instead of the scene. */
export function isViewer(search: string): boolean {
  return new URLSearchParams(search).has('viewer');
}

/** A picture in work. All of it belongs to one moment, because the storm waits until the picture is drawn. */
interface Work {
  readonly state: StormState;
  readonly step: number;
  readonly view: MapView;
  readonly sampling: Sampling;
  readonly layerKey: string;
  readonly image: LayerImage | null;    // null if the colored layer is off or still valid
}

/** Shows the storm from above in the container, docs/SPEC.md section 9, task 1.9. */
export function openViewer(container: HTMLElement, run: RunSettings): void {
  document.title = 'Storm viewer';

  // --- What the picture shows. After every change `refresh` has to be called. ---

  let layer: Layer | null = 'reflectivity';
  let height: number = config.startHeight;
  let stormRelative = false;
  let radar: Vec2 = [0, 0];
  const marks: Marks = { arrows: true, storm: true, tracks: true };
  let follow = true;
  let offset: Vec2 = [0, 0];    // of the middle of the map from the mesocyclone, or from the start if not following
  let scale = 1;
  let pointer: readonly [x: number, y: number] | null = null;
  let playing = false;
  let speed: number = config.startSpeed;
  let clock = 0;                // chosen time, steps, with a fraction while playing

  const createRun = () => {
    const replay = new Replay(createStorm, generateSounding(run.day), run.seed, run.day.wrapped);
    return { replay, timeline: buildTimeline(replay.storm.indices, run.seed) };
  };
  let { replay, timeline } = createRun();

  // --- Drawing ---

  const canvas = element('canvas', { tabIndex: 0 });
  canvas.setAttribute('role', 'application');
  canvas.ariaLabel = 'Map of the storm. The arrow keys move it, plus and minus zoom.';
  const caption = element('p');
  const mapBox = element('div', { className: 'viewer-map' }, canvas, caption);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('This browser has no 2D canvas.');
  const layerCanvas = element('canvas');
  let layerKey = '';            // what `layerCanvas` shows
  let work: Work | null = null;
  let changed = false;          // since the start of `work`
  let requested = false;
  let previousFrame = 0;
  let announced = false;        // the page already says that a jump is being computed
  let seekTime = 0;             // ms of calculation for the last jump and the last picture
  let pictureTime = 0;

  function refresh(): void {
    changed = true;
    root.ariaBusy = 'true';
    requestFrame();
  }

  function requestFrame(): void {
    if (requested) return;
    requested = true;
    requestAnimationFrame(frame);
  }

  const origin = (pos: Vec2): Vec2 => follow ? pos : [0, 0];

  function viewAt(pos: Vec2): MapView {
    const [east, north] = origin(pos);
    return {
      center: [east + offset[0], north + offset[1]], scale, width: mapBox.clientWidth, height: mapBox.clientHeight,
    };
  }

  /** Calculates for a few milliseconds: first the storm goes to the chosen time, then the colored layer is filled. */
  function frame(now: number): void {
    requested = false;
    const passed = Math.min(now - previousFrame, 100);
    previousFrame = now;
    if (playing) {
      clock = Math.min(clock + passed / 1000 * speed * stepsPerSecond, timeline.end);
      if (clock === timeline.end) setPlaying(false);
    }
    const start = performance.now();
    const isLate = () => performance.now() - start > config.budget;

    if (!work) {
      changed = false;
      replay.target = Math.floor(clock);
      const jumped = Math.abs(replay.target - replay.step) >= config.jump * stepsPerSecond;
      const arrived = replay.run(isLate);
      seekTime += performance.now() - start;
      if (!arrived) {
        progress.textContent = `Computing the storm: ${formatTime(replay.step)} of ${formatTime(replay.target)}`;
        requestFrame();
        return;
      }
      // The first question about rain at a new time takes long and cannot be divided, so the text has to be drawn before it.
      if (jumped && !announced) {
        announced = true;
        progress.textContent = 'Computing rain and hail…';
        requestFrame();
        return;
      }
      work = startWork();
    }
    const arrived = !work.image || work.image.run(isLate);
    if (!arrived) {
      pictureTime += performance.now() - start;
      if (pictureTime > 100) progress.textContent = 'Computing the map…';
      requestFrame();
      return;
    }
    show(work);
    work = null;
    pictureTime += performance.now() - start;
    progress.textContent = `Calculation: storm ${seekTime.toFixed(0)} ms, picture ${pictureTime.toFixed(0)} ms`;
    seekTime = 0;
    pictureTime = 0;
    announced = false;
    if (changed || playing) requestFrame();
    else root.ariaBusy = 'false';
  }

  function startWork(): Work {
    const { storm, step } = replay;
    const state = storm.state();
    const view = viewAt(state.pos);
    const sampling = { layer, height, stormRelative, radar };
    const key = JSON.stringify([step, view, sampling]);
    const image = layer && key !== layerKey ? new LayerImage(storm, state, sampling, layer, view) : null;
    return { state, step, view, sampling, layerKey: key, image };
  }

  function show({ state, step, view, sampling, layerKey: key, image }: Work): void {
    if (!context) return;
    if (image) {
      image.paint(layerCanvas);
      layerKey = key;
    }
    canvas.width = Math.round(view.width * devicePixelRatio);
    canvas.height = Math.round(view.height * devicePixelRatio);
    context.scale(devicePixelRatio, devicePixelRatio);
    const [x, y] = pointer ?? [view.width / 2, view.height / 2];
    drawMap(context, {
      storm: replay.storm, seed: run.seed, state, step, timeline, view, sampling, marks,
      anchor: origin(state.pos),
      layer: sampling.layer && layerCanvas,
      cross: pointer ? null : [x, y],
    });
    slider.show(step);
    stormFacts.show(describeStorm(state, step, timeline));
    pointTitle.textContent = pointer ? 'At the pointer' : 'At the middle of the map';
    pointFacts.show(describePoint(replay.storm, state, sampling, toGround(view, x, y)));
    root.dataset['step'] = String(step);
  }

  // --- Time ---

  function setPlaying(play: boolean): void {
    playing = play;
    if (play && clock >= timeline.end) clock = 0;
    playButton.textContent = play ? 'Pause' : 'Play';
    refresh();
  }

  function goTo(step: number | null): void {
    if (step === null) return;
    clock = step;
    refresh();
  }

  // --- Map ---

  /** Moves the map. `center` is on the ground. */
  function look(center: Vec2, newScale: number): void {
    const [east, north] = origin(replay.storm.state().pos);
    offset = [center[0] - east, center[1] - north];
    scale = Math.min(Math.max(newScale, config.scale.min), config.scale.max);
    refresh();
  }

  function setFollow(newFollow: boolean): void {
    const { center } = viewAt(replay.storm.state().pos);
    follow = newFollow;
    followChoice.update();
    look(center, scale);
  }

  function zoom(factor: number, x = mapBox.clientWidth / 2, y = mapBox.clientHeight / 2): void {
    const newScale = Math.min(Math.max(scale * factor, config.scale.min), config.scale.max);
    look(zoomAt(viewAt(replay.storm.state().pos), newScale, x, y).center, newScale);
  }

  function pan(x: number, y: number): void {
    offset = [offset[0] + x * scale, offset[1] - y * scale];
    refresh();
  }

  function fit({ size, offset: [east, north] }: { readonly size: number; readonly offset: Vec2 }): void {
    const { pos } = replay.storm.state();
    look([pos[0] + east, pos[1] + north], scaleFor(size, mapBox.clientWidth, mapBox.clientHeight));
  }

  function fitPath(): void {
    if (follow) setFollow(false);
    const easts = timeline.track.map(({ pos }) => pos[0]);
    const norths = timeline.track.map(({ pos }) => pos[1]);
    const [west, east, south, north] = [Math.min(...easts), Math.max(...easts), Math.min(...norths), Math.max(...norths)];
    look([(west + east) / 2, (south + north) / 2], Math.max(
      (east - west + 2 * config.pathMargin) / mapBox.clientWidth, (north - south + 2 * config.pathMargin) / mapBox.clientHeight,
    ));
  }

  canvas.addEventListener('pointerdown', ({ pointerId }) => canvas.setPointerCapture(pointerId));
  canvas.addEventListener('pointermove', (event) => {
    pointer = [event.offsetX, event.offsetY];
    if (canvas.hasPointerCapture(event.pointerId)) pan(-event.movementX, -event.movementY);
    else refresh();
  });
  canvas.addEventListener('pointerleave', () => {
    pointer = null;
    refresh();
  });
  canvas.addEventListener('wheel', (event) => {
    event.preventDefault();
    zoom(Math.exp(event.deltaY * config.wheelRate), event.offsetX, event.offsetY);
  }, { passive: false });

  // --- Run ---

  /** Another seed starts at an interesting moment. Another day keeps the time, so that the storms can be compared. */
  function changeRun(sameTime: boolean): void {
    ({ replay, timeline } = createRun());
    work = null;
    layerKey = '';
    clock = sameTime ? Math.min(clock, timeline.end) : interestingStep(timeline);
    showRun();
    refresh();
  }

  function showRun(): void {
    const { indices } = replay.storm;
    slider.showRun(timeline);
    dayFacts.show(describeDay(indices));
    summary.textContent = describeRun(timeline, indices);
    tornadoList.replaceChildren(...timeline.tornadoes.map(({ start, end, strongest, vm, rm, length }, i) =>
      element('li', {}, button(
        `${i + 1}. ${formatTime(start)}–${formatTime(end)}, ${Math.round(vm)} m/s, rm ${Math.round(rm)} m, ${(length / 1000).toFixed(1)} km`,
        () => goTo(strongest), 'Go to its strongest moment',
      ))));
    const middle = timeline.track[timeline.track.length >> 1]?.pos ?? [0, 0];
    radar = [middle[0], middle[1] - config.radarDistance];
    message.textContent = '';
  }

  function findTornado(): void {
    const days = new Map<number, DayIndices>();
    const seed = nextTornadoSeed((candidate) => {
      const day = dayWith(run, candidate);
      const indices = days.get(day.qv0) ?? dayIndices(generateSounding(day));
      days.set(day.qv0, indices);
      return indices;
    }, run.seed);
    if (seed !== null) seedInput.set(seed);
    else message.textContent = replay.storm.indices.lfc === null ? 'No seed gives a tornado on this day.'
      : `None of the next ${config.seedsToSearch} seeds has a tornado.`;
  }

  // --- Page ---

  const slider = timeSlider(goTo);
  const playButton = button('Play', () => setPlaying(!playing), 'Space');
  const progress = element('span', { className: 'progress' });
  const speedSelect = element('select', {}, ...config.speeds.map((value) =>
    element('option', { value: String(value), selected: value === speed }, `${value}×`)));
  speedSelect.addEventListener('change', () => { speed = Number(speedSelect.value); });
  const jumps = {
    KeyB: () => goTo(previousStart(timeline.phases, clock)),
    KeyN: () => goTo(nextStart(timeline.phases, clock)),
    KeyT: () => goTo(nextStart(timeline.tornadoes, clock) ?? timeline.tornadoes[0]?.start ?? null),
  };

  const legendBox = element('div');
  const heightOutput = element('output');
  const heightInput = element('input', {
    type: 'range', min: '0', max: String(config.heights.length - 1), step: '1',
    value: String(config.heights.indexOf(config.startHeight)),
  });
  const radarButton = button('Move radar here', () => {
    radar = viewAt(replay.storm.state().pos).center;
    refresh();
  }, 'To the middle of the map');
  const showLayer = () => {
    height = config.heights[heightInput.valueAsNumber] ?? height;
    heightOutput.textContent = formatLength(height);
    heightInput.setAttribute('aria-valuetext', formatLength(height));
    const colors = layer && layerScales[layer];
    const detail = `${stormRelative && layer !== 'reflectivity' ? 'relative to the storm ' : ''}at ${formatLength(height)}`;
    legendBox.replaceChildren(colors ? legend(colors, detail) : `No colors. Arrows ${detail}.`);
    caption.textContent = layer === 'reflectivity' ? 'Precipitation of the model at this moment: no radar delay, no beam height'
      : layer === 'radial' ? 'Horizontal wind of the model at this moment: no radar delay, no beam height' : '';
    radarButton.hidden = layer !== 'radial';
    layerChoice.update();
    frameChoice.update();
    refresh();
  };
  heightInput.addEventListener('input', showLayer);
  const layerChoice = choice<Layer | null>('Colors', [
    ['reflectivity', 'Reflectivity'], ['wind', 'Wind speed'], ['radial', 'Radial velocity'], [null, 'None'],
  ], () => layer, (value) => {
    layer = value;
    showLayer();
  });
  const frameChoice = choice('Wind', [[false, 'Ground'], [true, 'Storm']], () => stormRelative, (value) => {
    stormRelative = value;
    showLayer();
  });
  const followChoice = choice('Map', [[true, 'Follow storm'], [false, 'Fixed']], () => follow, setFollow);
  const mark = (name: keyof Marks, text: string) => checkbox(text, marks[name], (checked) => {
    marks[name] = checked;
    refresh();
  });
  const { storm, mesocyclone, tornado } = config.extents;

  const { moisture, rain, presets, wind, show: showDay } = dayFields(run.day, () => changeRun(true));
  const seedInput = seedField(run, () => {
    showDay();
    changeRun(false);
  });
  const message = element('p', { role: 'status', className: 'note' });
  const summary = element('p');
  const tornadoList = element('ol', { className: 'tornadoes' });
  const stormFacts = factList();
  const pointFacts = factList();
  const dayFacts = factList();
  const pointTitle = element('h2');

  const root = element('main', { className: 'viewer' },
    element('div', { className: 'viewer-tools' },
      element('div', { className: 'tool' }, 'Colors', layerChoice.element),
      element('label', { className: 'tool' }, 'Height', heightInput, heightOutput),
      element('div', { className: 'tool' }, 'Wind relative to', frameChoice.element),
      element('div', { className: 'tool' },
        mark('arrows', 'Arrows'), mark('storm', 'Vortices'), mark('tracks', 'Tracks')),
      element('div', { className: 'tool' }, 'Map', followChoice.element),
      element('div', { className: 'tool', role: 'group', ariaLabel: 'Zoom' }, 'Zoom to',
        button('Storm', () => fit(storm)), button('Mesocyclone', () => fit(mesocyclone)),
        button('Tornado', () => fit(tornado)), button('Path', fitPath),
        button('−', () => zoom(config.zoomStep), 'Zoom out'), button('+', () => zoom(1 / config.zoomStep), 'Zoom in'))),
    element('div', { className: 'viewer-legend' }, legendBox, radarButton),
    mapBox,
    element('div', { className: 'viewer-time' },
      slider.element,
      element('div', { className: 'tool' },
        playButton, element('label', {}, 'Speed ', speedSelect),
        button('Previous phase', jumps.KeyB, 'B'), button('Next phase', jumps.KeyN, 'N'),
        button('Next tornado', jumps.KeyT, 'T'), progress)),
    element('aside', { className: 'viewer-side debug-panel', ariaLabel: 'Run and values' },
      element('h1', {}, 'Storm viewer'),
      seedInput.element,
      element('div', { className: 'presets' },
        button('Next seed', () => seedInput.set((run.seed + 1) % 2 ** 32)), button('Next seed with a tornado', findTornado)),
      message, summary, tornadoList,
      element('h2', {}, 'Now'), stormFacts.element,
      pointTitle, pointFacts.element,
      element('h2', {}, 'Day'), presets, moisture, rain,
      element('details', {}, element('summary', {}, 'Hodograph'), ...wind),
      dayFacts.element,
      element('h2', {}, 'What the map shows'),
      element('p', { className: 'note' }, 'Everything is at the chosen height and at one moment. Reflectivity comes straight '
        + 'from the precipitation of the model, without the delay of a radar and without the rise of its beam with distance. '
        + 'The model computes it only inside the dotted square. '
        + 'Radial velocity is the horizontal wind along the line from the radar, also at the chosen height.'),
      element('p', { className: 'note' }, `Each ${config.cell}-pixel cell is one value at its center, not a mean, so gusts smaller than a `
        + 'cell look like grain when you zoom out.'),
      element('p', { className: 'note' }, 'Keys: Space play, B and N phases, T tornado. On the map: arrows, plus and minus. '
        + 'On the time slider: arrows 1 s, Page Up and Down 1 min.'),
      element('p', {}, element('a', { href: './' }, 'Back to the scene'))),
  );

  addEventListener('keydown', (event) => {
    const { code, target } = event;
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    if (target instanceof Element && target.matches('input[type=text], select')) return;
    if (code === 'Space') {
      if (target instanceof Element && target.matches('button, a, summary, input[type=checkbox]')) return;
      event.preventDefault();
      if (!event.repeat) setPlaying(!playing);
    } else if (code === 'KeyB' || code === 'KeyN' || code === 'KeyT') jumps[code]();
  });
  canvas.addEventListener('keydown', (event) => {
    const { panStep, zoomStep } = config;
    const actions: Record<string, () => void> = {
      ArrowLeft: () => pan(-panStep, 0), ArrowRight: () => pan(panStep, 0),
      ArrowUp: () => pan(0, -panStep), ArrowDown: () => pan(0, panStep),
      '+': () => zoom(1 / zoomStep), '=': () => zoom(1 / zoomStep), '-': () => zoom(zoomStep),
    };
    const action = actions[event.key];
    if (!action || event.metaKey || event.ctrlKey || event.altKey) return;
    event.preventDefault();
    action();
  });

  container.replaceChildren(root);
  showLayer();
  followChoice.update();
  changeRun(false);
  fit(storm);
  new ResizeObserver(refresh).observe(mapBox);
}
