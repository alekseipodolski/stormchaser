// The parameters of the commands, without a browser or files, so that tests/look.test.ts can check them.

export const modes = ['paused', 'running', 'moving', 'turning'] as const;
export type Mode = typeof modes[number];

/** Parameters as they come from the command line. */
export interface Given {
  build?: string[]; view?: string[]; out?: string; size?: string; ratio?: string; port?: string; area?: string;
  label?: string[]; picture?: string[]; mode?: string[]; rounds?: string; flight?: boolean; seconds?: string;
}

export interface View { readonly name: string; readonly title: string; readonly address: string }
export type NamedViews = Readonly<Record<string, { readonly title: string; readonly address: string }>>;
export type Command = 'shots' | 'sheet' | 'tremble' | 'memory' | 'time';

const shared = ['build', 'view', 'out', 'size', 'ratio', 'port'];
const own: Readonly<Record<Command, readonly string[]>> = {
  shots: ['area'], sheet: ['area', 'label', 'picture'], tremble: ['area', 'mode'], memory: [], time: ['rounds', 'flight', 'seconds'],
};

/** Chromium stops at a page with 62 pictures of the full size; 40 were tried and work. */
const maxPictures = 40;

/** A repeated parameter, or one with commas. An address of a view has commas of its own and stays whole. */
const list = (given: readonly string[] = []) => given.flatMap((part) => part.includes('=') ? [part] : part.split(',')).filter((part) => part !== '');

/** A name that is safe in a file name. */
export const fileName = (text: string) => text.replaceAll(/[^\w.-]+/g, '-').replaceAll(/^[-.]+|-+$/g, '');

/** "draft/x?ratio=1.5" is a build and what is added to the address of every view, to compare two addresses of one build. */
export function splitBuild(given: string): { place: string; address: string } {
  const [place = '', address = ''] = given.split('?', 2);
  return { place, address };
}

/** How wide the game draws, px: `ratio=1.5` in the address holds it to fewer pixels than the screen has. */
export function drawnWidth(width: number, ratio: number, address: string): number {
  return Math.floor(width * Math.min(ratio, Number(new URLSearchParams(address).get('ratio')) || Infinity));
}

function numbers(name: string, text: string, pattern: RegExp): number[] {
  const parts = pattern.exec(text)?.slice(1).map(Number);
  if (!parts) throw new Error(`--${name} ${text} is not understood, see the help`);
  return parts;
}

const positive = /^(\d+(?:\.\d+)?)$/;

function number(name: string, text: string): number {
  const [value = 0] = numbers(name, text, positive);
  if (value === 0) throw new Error(`--${name} must be more than 0`);
  return value;
}

export function readViews(given: readonly string[] | undefined, named: NamedViews): View[] {
  return list(given).map((name) => {
    if (name.includes('=')) return { name: fileName(name), title: name, address: name.replace(/^\?/, '') };
    const view = Object.hasOwn(named, name) ? named[name] : undefined;
    if (!view) throw new Error(`There is no view "${name}". The command "views" lists them all`);
    return { name, ...view };
  });
}

/** Checks what was given and fills in the rest. Throws an Error with a text for the user. */
export function readOptions(command: Command, given: Given, named: NamedViews) {
  const unused = Object.keys(given).find((name) => !shared.includes(name) && !own[command].includes(name));
  if (unused) throw new Error(`"${command}" does not use --${unused}`);
  if (!given.out) throw new Error('--out is missing: the folder for everything that is written');

  const [width = 0, height = 0] = numbers('size', given.size ?? '1920x1080', /^(\d+)x(\d+)$/);
  const ratio = number('ratio', given.ratio ?? '1');
  const [x = 0, y = 0, w = 0, h = 0] = given.area ? numbers('area', given.area, /^(\d+),(\d+),(\d+),(\d+)$/) : [0, 0, width * ratio, height * ratio];
  if (w === 0 || h === 0 || x + w > width * ratio || y + h > height * ratio) throw new Error('--area is not inside the picture');

  const pictures = (given.picture ?? []).map((text) => {
    const split = text.lastIndexOf('=');
    if (split < 1) throw new Error(`--picture ${text} is not label=file`);
    return { label: text.slice(0, split), file: text.slice(split + 1) };
  });
  const builds = list(given.build);
  const views = readViews(given.view ?? (command === 'memory' ? ['shaders-clear', 'shaders-overcast'] : []), named);
  if (pictures.length > 0 && builds.length + views.length > 0) throw new Error('Give either --picture or --build with --view');
  if (pictures.length === 0 && builds.length === 0) throw new Error('--build is missing: a built folder, a commit or a branch');
  if (given.flight && views.length > 0) throw new Error('A flight has a path of its own and takes no --view');
  if (!given.flight && given.seconds) throw new Error('--seconds is only for --flight');
  if (pictures.length === 0 && !given.flight && views.length === 0) throw new Error('--view is missing. The command "views" lists them all');

  if (command === 'sheet' && (pictures.length || builds.length * views.length) > maxPictures) {
    throw new Error(`A sheet holds at most ${maxPictures} pictures. Make several, each with its own --out`);
  }

  const chosen = list(given.mode ?? [...modes]);
  const wrong = chosen.find((mode) => !modes.includes(mode as Mode));
  if (wrong) throw new Error(`There is no mode "${wrong}", only ${modes.join(', ')}`);
  const labels = given.label ?? (builds.length === 2 ? ['Сейчас', 'Стало'] : []);
  if (labels.length > 0 && labels.length !== builds.length) throw new Error('Give one --label for every --build');

  return {
    builds, views, out: given.out, pictures, labels, ratio,
    size: { width, height },
    area: { x, y, width: w, height: h },
    port: given.port ? number('port', given.port) : 0,
    modes: chosen as Mode[],
    rounds: Math.ceil(number('rounds', given.rounds ?? '5')),
    flight: given.flight ?? false,
    seconds: given.seconds ? number('seconds', given.seconds) : null,
  };
}

/** 0, 1, 2, then 1, 2, 0 and so on, so that no build is always measured first. */
export const inTurn = <T>(items: readonly T[], round: number): T[] => items.map((_, i) => items[(i + round) % items.length] as T);

export function median(values: readonly number[]): number {
  const sorted = values.toSorted((a, b) => a - b);
  return sorted[Math.max(Math.ceil(sorted.length / 2), 1) - 1] ?? NaN;
}
