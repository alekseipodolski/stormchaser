import { generateSounding } from '../../atmosphere/hodograph';
import { dayIndices } from '../../atmosphere/indices';
import type { LocalTime } from '../../atmosphere/sun';
import type { Vec2 } from '../../atmosphere/types';
import { moments } from '../../config/moments';
import { player as config } from '../../config/player';
import type { CameraPose } from '../../render/coordinates';
import type { StormMoment } from '../../storm/moment';
import { nextTornadoSeed } from '../../storm/timeline';
import { formatHour, sunTimes, withHour } from '../clock';
import { element } from '../element';
import { dayOf, dayWith, parseSeed, withSeed } from '../run';
import type { RunSettings } from '../run';
import type { StormClient } from '../storm-client';
import { lifeOf } from '../storm-life';
import type { StormLife } from '../storm-life';
import { Bar } from './bar';
import { button, icon, setAttribute, setText } from './icons';
import { linkTo, viewerLink } from './link';
import { goAlong, isStillThere, poseOf } from './marked';
import { pictures } from './pictures';
import { catchPeak, dayRange, dayTicks, isInside, nearRange, nextTornado, placeTicks, shareOf, stormTicks, sunText } from './scale';
import type { PlacedTick, Range } from './scale';
import { Settings } from './settings';
import type { SettingsTab } from './settings';
import { calculatingText, describeLife, failedText, formatSeconds, lightText, phaseText } from './texts';

export interface PlayerOptions {
  readonly storm: StormClient;
  /** The player changes it in place and then calls `onRunChange`. */
  readonly run: RunSettings;
  /** The seed or the day is another one. The storm has to start again at this second. */
  readonly onRunChange: (second: number) => void;
  /** The new storm is there, and what else belongs to its day has to come now and not before. */
  readonly onRunShown: () => void;
  /** At the start of the page. */
  readonly time: LocalTime;
  readonly onTime: (time: LocalTime) => void;
  readonly pose: () => CameraPose;
  readonly place: (pose: CameraPose) => void;
  /** Between the tab of the storm and the help, and after it. */
  readonly tabs: { readonly weather: SettingsTab; readonly look: SettingsTab; readonly dev: SettingsTab };
}

/** `?panel=off` opens the page without the player. */
export function isPanelHidden(search: string): boolean {
  return new URLSearchParams(search).get('panel') === 'off';
}

const visitKey = 'stormchaser.visited';
/** Whether somebody has opened the player in this browser before. */
function isKnown(): boolean {
  try {
    return localStorage.getItem(visitKey) !== null;
  } catch {
    return true; // the browser keeps nothing, and the hint would come every time
  }
}

/** The light of the day on its bar: minutes from sunrise, from midnight, and from sunset. The colors are in player.css. */
const dayColors = {
  rise: [[-34, 'night'], [0, 'sunrise'], [61, 'morning']],
  day: [[600, 'forenoon'], [960, 'afternoon'], [1110, 'evening']],
  set: [[-58, 'gold'], [-13, 'low-sun'], [0, 'sunset'], [15, 'dusk'], [32, 'late-dusk'], [57, 'dark-sky']],
} as const;

const isOnTornado = ({ tornadoes }: StormLife, { at, beside }: PlacedTick) => !beside && tornadoes.some(({ start, end }) => at > start && at < end);

const phaseKind = { tower: 'quiet', organizing: 'builds', rfd: 'builds', tornado: 'tornado', rope: 'tornado', decay: 'quiet' } as const;

/** What a card shows as soon as its storm is there. */
interface Awaited {
  /** Of the storm, see `StormClient.jump`. */
  readonly jump: number;
  readonly pose: CameraPose;
  readonly minute: number;
}

/** The player at the bottom of the page with the cards and the settings, docs/SPEC.md, "The player". */
export class Player {
  readonly element = element('div', { className: 'player' });
  readonly #options: PlayerOptions;
  readonly #controls = element('div');
  readonly #settings: Settings;
  readonly #toast = element('p', { className: 'toast', role: 'status' });
  readonly #narrow = matchMedia('(max-width: 760px)');
  /** There is room for the cards or for the settings, not for both. */
  readonly #small = matchMedia('(max-width: 760px), (max-height: 500px)');

  readonly #stormBar: Bar;
  readonly #dayBar: Bar;
  readonly #stormTime = element('strong');
  readonly #stormText = element('span', { role: 'status' });
  readonly #dayTime = element('strong');
  readonly #lightText = element('span');
  readonly #shortTime = element('strong', { className: 'narrow' });
  readonly #play: HTMLButtonElement;
  readonly #speed: HTMLButtonElement;
  readonly #zoom: HTMLButtonElement;
  readonly #momentsButton: HTMLButtonElement;
  readonly #settingsButton: HTMLButtonElement;
  readonly #showButton: HTMLButtonElement;
  readonly #allDay: HTMLButtonElement;
  readonly #seed = element('input', { type: 'text', inputMode: 'numeric' });
  readonly #lifeText = element('p', { className: 'note' });
  readonly #cards: readonly { readonly card: HTMLButtonElement; readonly note: HTMLElement }[];
  readonly #cardRow = element('div', { className: 'cards', role: 'group', ariaLabel: 'Beautiful moments' });

  #life: StormLife;
  readonly #sun;
  #minute: number;
  #isWholeDay = false;
  /** What the magnifier shows, null without it. */
  #near: Range | null = null;
  #speedNow = 0;
  /** The card that set the view, and what of it still waits for the storm. */
  #moment: number | null = null;
  #awaited: Awaited | null = null;
  /** The jump to a new run that is not shown yet. */
  #newRun: number | null = null;
  /** Where the storm was in the last picture, and the jump that brought it there. */
  #stormAt: { readonly pos: Vec2; readonly jump: number } | null = null;
  #lastStorm = Infinity;
  #isKnown = isKnown();
  #spoken = { text: '', at: -Infinity };
  #addressTimer = 0;
  #toastTimer = 0;
  #stillTimer = 0;

  constructor(options: PlayerOptions) {
    this.#options = options;
    const { storm, run, time, tabs } = options;
    this.#minute = time.hour * 60;
    this.#sun = sunTimes(time);
    this.#life = this.#findLife();
    const update = () => this.update(performance.now());

    this.#stormBar = new Bar({
      kind: 'storm', name: 'Time of the storm', step: config.stormStep,
      choose: (value, unit) => catchPeak(this.#life, value, unit * config.catch),
      describe: (value) => `${formatSeconds(value)}  ${phaseText(this.#life, value)}`,
      onInput: (value) => this.#seek(value),
    }, update);
    this.#dayBar = new Bar({
      kind: 'day', name: 'Time of day', step: config.dayStep,
      choose: (value) => Math.round(value),
      describe: (value, unit) => this.#describeDay(value, unit),
      onInput: (value) => this.#setMinute(value),
    }, update);

    this.#play = button({ icon: 'play', className: 'play' }, () => this.#togglePlay());
    const next = button({ icon: 'next', name: 'Next tornado', title: 'Next tornado (N)', className: 'wide' }, () => this.#goToTornado());
    this.#speed = button({ text: '1×', className: 'speed', title: 'Speed of the storm' }, () => this.#changeSpeed());
    this.#zoom = button({ icon: 'zoom', name: 'Zoom to this tornado' }, () => this.#toggleZoom());
    this.#momentsButton = button({ icon: 'cards', text: 'Moments', name: 'Moments', title: 'Beautiful moments (M)' }, () => this.#showCards(Boolean(this.#cardRow.hidden)));
    this.#settingsButton = button({ icon: 'menu', text: 'Settings', name: 'Settings', title: 'Storm, weather, look, help' }, () => this.#showSettings(!this.#settings.visible));
    const hide = button({ icon: 'close', name: 'Hide all controls', title: 'Hide all controls (P)', className: 'wide' }, () => { this.visible = false; });
    this.#showButton = button({ icon: 'eye', text: 'Show controls', className: 'show' }, () => { this.visible = true; });
    this.#showButton.hidden = true;
    for (const part of ['ground', 'text', 'shade'] as const) this.element.style.setProperty(`--show-${part}`, String(config.showButton[part]));

    this.#cards = moments.map((moment, i) => {
      const note = element('small');
      const picture = element('img', { alt: '', src: pictures[i] ?? '', decoding: 'async' });
      const card = element('button', { type: 'button', className: 'card' }, picture, element('span', {}, element('b', {}, moment.name), note));
      card.addEventListener('click', (event) => {
        this.#goToMoment(i);
        if (event.detail > 0) card.blur();
      });
      return { card, note };
    });
    this.#cardRow.append(...this.#cards.map(({ card }) => card));

    this.#allDay = button({ text: 'Show all 24 hours of the day' }, () => {
      this.#isWholeDay = !this.#isWholeDay;
      update();
    });
    this.#settings = new Settings([
      { name: 'Storm', content: this.#stormTab() },
      tabs.weather,
      tabs.look,
      { name: 'Help', content: [help(), button({ icon: 'close', text: 'Hide all controls', className: 'narrow' }, () => { this.visible = false; })] },
      tabs.dev,
    ]);

    this.#controls.append(
      this.#settings.element,
      this.#cardRow,
      element('section', { className: 'panel', ariaLabel: 'Player' },
        element('div', { className: 'main' }, this.#play, next),
        texts('of-storm', this.#stormTime, this.#shortTime, this.#stormText), this.#stormBar.element,
        element('div', { className: 'more' }, this.#speed, this.#zoom, this.#momentsButton, this.#settingsButton, hide),
        texts('of-day', this.#dayTime, this.#lightText), this.#dayBar.element),
    );
    this.element.append(this.#controls, this.#toast, this.#showButton);

    this.#speedNow = Math.max(config.speeds.findIndex((speed) => speed === storm.speed), 0);
    this.#seed.value = String(run.seed);
    this.#showCards(false);
    this.#controls.hidden = true;
    this.#narrow.addEventListener('change', update);
    if (isPanelHidden(location.search)) this.#listen(); // P brings the player
  }

  /** The picture is there: shows the button that opens the player, if the address does not hide it. */
  offer(): void {
    if (isPanelHidden(location.search)) return;
    this.#listen();
    this.#showButton.hidden = false;
    this.#stir();
  }

  /** The player is opened for the first time in this browser. */
  #greet(): void {
    this.#isKnown = true;
    try {
      localStorage.setItem(visitKey, 'yes');
    } catch {} // full: the hint comes again next time
    this.#showCards(true);
    this.#controls.append(firstHint());
  }

  #listen(): void {
    addEventListener('keydown', (event) => this.#press(event));
    for (const type of ['pointermove', 'pointerdown'] as const) addEventListener(type, () => this.#stir());
  }

  get visible(): boolean {
    return !this.#controls.hidden;
  }
  /** What is hidden measures nothing. */
  set visible(visible: boolean) {
    if (visible === this.visible) return;
    if (!visible) this.#settings.visible = false;
    this.#controls.hidden = !visible;
    this.#showButton.hidden = visible;
    if (visible) {
      this.#hush();
      if (!this.#isKnown && !isPanelHidden(location.search)) this.#greet();
    } else {
      this.#stir();
      this.say('Press P to bring the controls back');
    }
    this.update(performance.now());
  }

  /** The day has been changed by hand: the same second of another storm. */
  changeDay(): void {
    this.#beginRun(this.#options.storm.time);
  }

  /** The address of what one sees now. */
  get link(): string {
    const { run, storm, pose } = this.#options;
    return linkTo(location.href, { run, storm: storm.time, isPlaying: storm.playing, minute: this.#minute, pose: pose() });
  }

  /** Call it with every frame. `moment` is what `StormClient.update` gave for it, `now` the clock of the page, ms. */
  show(moment: StormMoment | null, now: number): void {
    if (moment) this.#follow(moment.state.pos);
    this.update(now);
  }

  /**
   * After a jump the storm is kilometers away. The camera goes along, so that it has the same view of the storm. It also goes along with a
   * storm that plays very fast.
   */
  #follow(pos: Vec2): void {
    const { storm, pose, place } = this.#options;
    const last = this.#stormAt;
    this.#stormAt = { pos, jump: storm.shownJump };
    if (last && (last.jump !== storm.shownJump || storm.speed >= config.followFrom)) place(goAlong(pose(), last.pos, pos));
  }

  update(now: number): void {
    const { storm, pose } = this.#options;
    const { time, shownJump } = storm;
    // Until a new storm is there, all of the picture before it stays: air, camera and light too.
    if (this.#newRun !== null && shownJump >= this.#newRun) {
      this.#newRun = null;
      this.#options.onRunShown();
    }
    if (storm.failed) {
      this.#awaited = null;
      this.#moment = null;
    }
    if (this.#awaited && shownJump >= this.#awaited.jump) {
      const { pose: chosen, minute } = this.#awaited;
      this.#awaited = null;
      this.#options.place(chosen);
      this.#light(minute);
    }
    // A storm that plays stops at its end. An address after the end still plays on.
    if (storm.playing && !this.#life.isCutOff && this.#lastStorm < this.#life.end && time >= this.#life.end) storm.playing = false;
    this.#lastStorm = time;
    if (this.#moment !== null && !this.#awaited) {
      const moment = moments[this.#moment];
      if (!moment || !isStillThere(moment, { storm: time, pose: pose() })) this.#moment = null;
    }
    if (this.visible) this.#paint(now);
  }

  #paint(now: number): void {
    const { storm } = this.#options;
    const { time, playing, seeking, failed } = storm;
    const life = this.#life;
    const isNarrow = this.#narrow.matches;
    const clock = formatHour(this.#minute / 60);
    const light = lightText(this.#minute, this.#sun);

    setText(this.#stormTime, formatSeconds(time));
    const form = isNarrow ? 1 : 0;
    setText(this.#stormText, failed ? failedText[form] : seeking ? calculatingText[form] : phaseText(life, time, isNarrow));
    setText(this.#dayTime, clock);
    setText(this.#shortTime, clock);
    setText(this.#lightText, light);

    const { width } = this.#stormBar;
    if (this.#near && !isInside(this.#near, Math.min(time, life.end))) this.#near = nearRange(life, time);
    const range: Range = this.#near ?? [0, life.end];
    this.#stormBar.draw([this.#options.run.seed, life.end, life.tornadoes.length, ...range, width].join(' '), range, () => {
      const wide = (from: number, to: number) => (shareOf(range, to) - shareOf(range, from)) * width;
      const numbered = this.#near ? [] : life.tornadoes.map(({ start, end }, i) => ({ start, end, number: String(i + 1), px: wide(start, end) }));
      return {
        background: '',
        spans: life.phases.map(({ phase, start, end }) => ({ className: phaseKind[phase], from: start, to: end })),
        names: numbered.filter(({ px }) => px > 11).map(({ start, end, number, px }) =>
          ({ from: start, to: end, content: px > 30 ? [icon('tornado'), number] : [number] })),
        // Under the magnifier the hours lie also on a tornado, but not over its ends: the letters are dark there and light beside it.
        ticks: placeTicks(stormTicks(life, range, width, this.#near !== null), range, width, life.tornadoes.flatMap(({ start, end }): Range[] => {
          const [from, to] = [shareOf(range, start) * width, shareOf(range, end) * width];
          return this.#near ? [[from, from], [to, to]] : [[from, to]];
        })).map((tick) => ({ ...tick, className: isOnTornado(life, tick) ? 'light' : '' })),
      };
    });
    this.#stormBar.show(time, this.#spokenTime(`${formatSeconds(time)}, ${phaseText(life, time)}`, now), seeking && !failed);

    const day = dayRange(this.#isWholeDay, this.#minute);
    const { rise, set } = this.#sun;
    this.#dayBar.draw([...day, this.#dayBar.width].join(' '), day, () => ({
      background: `linear-gradient(90deg, ${[
        ...dayColors.rise.map(([at, color]) => [at + rise, color] as const), ...dayColors.day.filter(([at]) => at > rise + 61 && at < set - 58), ...dayColors.set.map(([at, color]) => [at + set, color] as const),
      ].map(([at, color]) => `var(--${color}) ${((at - day[0]) / (day[1] - day[0]) * 100).toFixed(2)}%`).join(', ')})`,
      spans: [],
      names: [],
      ticks: placeTicks(dayTicks(this.#sun, day, this.#dayBar.width), day, this.#dayBar.width)
        .map((tick) => ({ ...tick, className: tick.at > rise && tick.at < set ? 'light' : '' })),
    }));
    this.#dayBar.show(this.#minute, `${clock}, ${light}, ${sunText('sunset', set).replace('Sunset', 'sunset at')}`, false);

    const playName = playing ? 'Pause' : 'Play';
    if (this.#play.ariaLabel !== playName) {
      this.#play.ariaLabel = playName;
      this.#play.title = `${playName} (Space)`;
      this.#play.replaceChildren(icon(playing ? 'pause' : 'play'));
    }
    const speed = config.speeds[this.#speedNow] ?? 1;
    setText(this.#speed, `${speed}×`);
    setAttribute(this.#speed, 'aria-label', `Speed of the storm: ${speed} times`);
    if (this.#speed.classList.contains('fast') !== speed > 1) this.#speed.classList.toggle('fast', speed > 1);
    setAttribute(this.#zoom, 'aria-pressed', String(this.#near !== null));
    setAttribute(this.#allDay, 'aria-pressed', String(day[0] === config.wholeDay[0]));
    setText(this.#lifeText, describeLife(life));

    for (const [i, { card, note }] of this.#cards.entries()) {
      const { minute, seed } = moments[i] ?? { minute: 0, seed: 0 };
      const isChosen = i === this.#moment;
      setAttribute(card, 'aria-current', String(isChosen && !this.#awaited));
      const text = !isChosen ? `${formatHour(minute / 60)}, storm ${seed}` : this.#awaited ? calculatingText[1] : 'You are here';
      if (note.textContent !== text) note.replaceChildren(...text === 'You are here' ? [icon('check')] : [], text);
    }
  }

  /** The time under the pointer with its light, and near a sign of the sun the exact time of that. */
  #describeDay(minute: number, unit: number): string {
    const own = formatHour(minute / 60);
    const near = ([['sunset', this.#sun.set], ['sunrise', this.#sun.rise]] as const).find(([, at]) => Math.abs(minute - at) < config.signReach * unit);
    if (!near) return `${own}  ${lightText(minute, this.#sun)}`;
    const text = sunText(near[0], near[1]);
    return text.endsWith(own) ? text : `${own}  ${text}`;
  }

  /** The time for a screen reader, or null: it would read every second of a storm that plays. */
  #spokenTime(text: string, now: number): string | null {
    const phase = text.slice(text.indexOf(','));
    const isDue = !this.#options.storm.playing || !this.#spoken.text.endsWith(phase) || now - this.#spoken.at > config.spokenEvery * 1000;
    if (!isDue) return null;
    this.#spoken = { text, at: now };
    return text;
  }

  #findLife(): StormLife {
    const { seed, day } = this.#options.run;
    return lifeOf(dayIndices(generateSounding(day)), seed);
  }

  /** After a change of the run. */
  #beginRun(second: number): void {
    this.#moment = null;
    this.#awaited = null;
    this.#life = this.#findLife();
    if (this.#near) this.#near = nearRange(this.#life, second);
    this.#seed.value = String(this.#options.run.seed);
    this.#lastStorm = Infinity;
    this.#options.onRunChange(second);
    this.#newRun = this.#options.storm.jump;
  }

  #setSeed(seed: number): void {
    const { run } = this.#options;
    this.#seed.value = String(run.seed);
    if (seed === run.seed) return;
    Object.assign(run.day, dayWith(run, seed));
    run.seed = seed;
    history.replaceState(history.state, '', withSeed(location.href, seed));
    const life = this.#findLife();
    this.#beginRun(life.tornadoes[0]?.strongest ?? Math.min(config.withoutTornado, life.end));
  }

  #seek(second: number): void {
    this.#moment = null;
    this.#lastStorm = Infinity;
    this.#options.storm.seek(Math.max(Math.min(second, this.#life.end), 0));
    this.update(performance.now());
  }

  /** The light of this minute, now. */
  #light(minute: number): void {
    this.#minute = minute;
    this.#options.onTime({ ...this.#options.time, hour: minute / 60 });
    clearTimeout(this.#addressTimer);
    this.#addressTimer = setTimeout(() => {
      history.replaceState(history.state, '', withHour(location.href, this.#minute / 60));
    }, config.addressDelay);
  }

  #setMinute(minute: number): void {
    this.#moment = null;
    if (this.#awaited) this.#awaited = { ...this.#awaited, minute };
    const [first, last] = config.wholeDay;
    this.#light(Math.max(Math.min(minute, last), first));
    this.update(performance.now());
  }

  #togglePlay(): void {
    const { storm } = this.#options;
    if (!storm.playing && !this.#life.isCutOff && Math.abs(storm.time - this.#life.end) < 1) storm.seek(0);
    storm.playing = !storm.playing;
    this.update(performance.now());
  }

  #changeSpeed(): void {
    this.#setSpeed((this.#speedNow + 1) % config.speeds.length);
    this.update(performance.now());
  }

  /** `index` in `config.speeds` */
  #setSpeed(index: number): void {
    this.#speedNow = index;
    this.#options.storm.speed = config.speeds[index] ?? 1;
  }

  #toggleZoom(): void {
    this.#near = this.#near ? null : nearRange(this.#life, this.#options.storm.time);
    this.update(performance.now());
  }

  #goToTornado(): void {
    const next = nextTornado(this.#life, this.#options.storm.time);
    if (next !== null) this.#seek(next);
    else this.say(this.#life.tornadoes.length > 0 ? 'No later tornado in this storm' : 'This storm makes no tornado');
  }

  #goToMoment(i: number): void {
    const moment = moments[i];
    if (!moment) return;
    const { run, storm } = this.#options;
    const day = dayOf(moment.seed);
    if (moment.seed === run.seed && JSON.stringify(run.day) === JSON.stringify(day)) storm.seek(moment.storm);
    else {
      Object.assign(run.day, day);
      run.seed = moment.seed;
      history.replaceState(history.state, '', withSeed(location.href, moment.seed));
      this.#beginRun(moment.storm);
    }
    this.#moment = i;
    this.#lastStorm = Infinity;
    this.#awaited = { jump: storm.jump, pose: poseOf(moment), minute: moment.minute };
    this.#setSpeed(0); // else the moment is over at once
    this.update(performance.now());
  }

  #showCards(isOpen: boolean): void {
    this.#cardRow.hidden = !isOpen;
    this.element.classList.toggle('with-cards', isOpen);
    setAttribute(this.#momentsButton, 'aria-expanded', String(isOpen));
    if (isOpen && this.#small.matches) this.#showSettings(false);
  }

  #showSettings(isOpen: boolean): void {
    this.#settings.visible = isOpen;
    setAttribute(this.#settingsButton, 'aria-expanded', String(isOpen));
    if (isOpen && this.#small.matches) this.#showCards(false);
  }

  #stormTab(): HTMLElement[] {
    const { run } = this.#options;
    const input = this.#seed;
    input.addEventListener('change', () => this.#setSeed(parseSeed(input.value.trim()) ?? run.seed));
    // Leaving the field gives the keyboard back to the camera.
    input.addEventListener('keydown', ({ key }) => {
      if (key === 'Escape') input.value = String(run.seed);
      if (key === 'Escape' || key === 'Enter') input.blur();
    });
    const by = (step: number) => this.#setSeed((run.seed + step + 2 ** 32) % 2 ** 32);
    const search = () => {
      const found = nextTornadoSeed((seed) => dayIndices(generateSounding(dayWith(run, seed))), run.seed);
      if (found === null) this.say('No storm of this weather makes a tornado');
      else this.#setSeed(found);
    };
    input.ariaLabel = 'Storm number';
    return [
      element('h3', {}, 'Storm number'),
      element('div', { className: 'row' },
        button({ icon: 'left', name: 'Previous storm' }, () => by(-1)), input, button({ icon: 'right', name: 'Next storm' }, () => by(1)),
        button({ text: 'Next with a tornado' }, search)),
      this.#lifeText,
      this.#allDay,
      element('div', { className: 'apart' },
        // The game stays where it is. The address is made at the click, because the run changes in place.
        button({ text: 'Storm viewer', title: 'Opens in a new tab' }, () => { window.open(viewerLink(run), '_blank', 'noopener'); }),
        element('p', { className: 'note' }, 'This storm from above: rain, wind, tornadoes')),
    ];
  }

  /** Says something for a moment at the top of the page. */
  say(text: string): void {
    setText(this.#toast, text);
    this.#toast.classList.add('on');
    clearTimeout(this.#toastTimer);
    this.#toastTimer = setTimeout(() => this.#hush(), config.toast);
  }

  #hush(): void {
    this.#toast.classList.remove('on');
    setText(this.#toast, '');
  }

  /** The button that brings the controls back fades while the pointer rests, but not before somebody knows what it opens. */
  #stir(): void {
    if (this.#showButton.hidden) return;
    this.#showButton.classList.remove('still');
    clearTimeout(this.#stillTimer);
    if (!this.#isKnown) return;
    this.#stillTimer = setTimeout(() => this.#showButton.classList.add('still'), config.showButton.rest);
  }

  #press(event: KeyboardEvent): void {
    const { target, code, key, shiftKey, repeat } = event;
    if (event.metaKey || event.ctrlKey || event.altKey || !(target instanceof Element)) return;
    if (target.matches('input[type=text], textarea, select')) return;
    const minutes = config.lightStep;
    const seconds = shiftKey ? config.stormStep.large : config.stormStep.usual;
    const held: Record<string, () => void> = {
      // The arrows belong to a slider and to a choice that has the focus.
      ...target.matches('input') ? {} : {
        ArrowLeft: () => this.#seek(this.#options.storm.time - seconds),
        ArrowRight: () => this.#seek(this.#options.storm.time + seconds),
      },
      Comma: () => this.#setMinute(this.#minute - minutes),
      Period: () => this.#setMinute(this.#minute + minutes),
    };
    const once: Record<string, () => void> = {
      // Space presses the button that has the focus.
      ...target.matches('button, summary, a, input[type=checkbox], input[type=radio]') ? {} : { Space: () => this.#togglePlay() },
      KeyN: () => this.#goToTornado(),
      KeyM: () => this.#showCards(Boolean(this.#cardRow.hidden)),
      KeyP: () => { this.visible = !this.visible; },
      Escape: () => this.#showSettings(false),
    };
    const run = key === '?' ? this.#openHelp : held[code] ?? (repeat ? undefined : once[code]);
    if (!run || (!this.visible && (key === '?' || code === 'KeyM'))) return; // nobody would see what they open
    event.preventDefault();
    run();
  }

  readonly #openHelp = () => {
    this.#settings.open('Help');
    this.#showSettings(true);
  };
}

const texts = (className: string, ...content: Node[]) => element('div', { className: `texts ${className}` }, ...content);
const keys = (...names: string[]) => names.flatMap((name, i) => [...i > 0 ? [' '] : [], element('kbd', {}, name)]);

function help(): HTMLElement {
  const lines: [(Node | string)[], string][] = [
    [['Drag'], 'look around'],
    [keys('W', 'A', 'S', 'D'), 'fly'],
    [keys('E', 'Q'), 'up, down'],
    [[...keys('Shift'), ' or wheel'], 'faster, slower'],
    [keys('Space'), 'play or pause the storm'],
    [keys('←', '→'), 'storm by 10 s, with Shift 1 min'],
    [keys('N'), 'next tornado'],
    [keys(',', '.'), 'daylight by 5 min'],
    [keys('M'), 'beautiful moments'],
    [keys('P'), 'hide all controls'],
  ];
  return element('dl', { className: 'keys' }, ...lines.flatMap(([name, text]) => [element('dt', {}, ...name), element('dd', {}, text)]));
}

function firstHint(): HTMLElement {
  const text = element('span', {}, 'Drag to look around', element('span', { className: 'by-keys' }, ', ', ...keys('W', 'A', 'S', 'D'), ' to fly, ', ...keys('P'), ' hides the controls'));
  const hint: HTMLElement = element('div', { className: 'hint' }, text, button({ text: 'Got it' }, () => hint.remove()));
  return hint;
}
