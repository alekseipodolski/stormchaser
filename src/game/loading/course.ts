import { course as config } from '../../config/loading';

/** Rows of blocks in the picture, and how many of them lie in one field of the tape. */
export const rows = 60;
const fieldRows = 6;
/** Widths of the blocks of a field in halves. Every other field begins with a half one, as on a DV tape. */
const widths = {
  usual: [[2, 2, 2, 2, 1], [1, 2, 2, 2, 2]],
  small: [[2, 2, 2], [1, 2, 2, 1]],
} as const;
const fieldsAcross = 5;

export interface Block {
  /** In halves of a block. */
  readonly x: number;
  readonly row: number;
  readonly width: number;
  /** Its middle, 0 to 1 across the picture. */
  readonly across: number;
  /** Two numbers from 0 to 1: the same for a clod of blocks, and for a short run within a row. */
  readonly clod: number;
  readonly run: number;
}

/** What lies over the picture at a block. A number: a piece of the kept picture from so many halves farther right. */
export type Cover = 'nothing' | 'ground' | 'squares' | 'coarse' | number;

/** Always the same, so that the flashes of the course are always those that were counted. */
function noise(n: number): number {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

/** Halves of a block across the picture. */
export const halvesOf = (isSmall: boolean) => isSmall ? 30 : 45;

export function blocksOf(isSmall: boolean): Block[] {
  const halves = halvesOf(isSmall);
  const blocks: Block[] = [];
  for (let row = 0; row < rows; row++) {
    const inField = widths[isSmall ? 'small' : 'usual'][Math.floor(row / fieldRows) % 2] ?? [];
    let x = 0;
    for (let field = 0; field < fieldsAcross; field++) {
      for (const width of inField) {
        blocks.push({
          x, row, width, across: (x + width / 2) / halves,
          clod: noise(Math.floor(x / 4) * 7 + Math.floor(row / 3) * 53 + 11),
          run: noise(Math.floor((x + row * 3) / 5) * 13 + row * 71),
        });
        x += width;
      }
    }
  }
  return blocks;
}

/** The last moment at which something has changed, ms. */
export const jumpBefore = (time: number) => config.jumps.findLast((jump) => time >= jump) ?? 0;
export const courseEnd = config.jumps[config.jumps.length - 1] ?? 0;

/** `time`: one of the jumps, ms. */
export function coverAt({ row, across, clod, run }: Block, time: number): Cover {
  const band = config.bands.findLast(([first]) => row >= first);
  if (!band || time >= courseEnd) return 'nothing';
  const [first, comes, right, shift, lateFrom] = band;
  if (shift !== 0 && run > 0.62 && time >= 200) return 'nothing';
  // The base of the storm slips once more.
  if (time >= 433 && time < 534 && row > 22 && row < 30 && across > 0.2 + noise(row * 3) * 0.3) return row < 26 ? 5 : -7;
  const isLate = across + (noise(row * 7 + first) - 0.5) * 0.3 > lateFrom;
  const from = isLate ? comes + 100 : comes;
  const until = isLate ? right : shift !== 0 && right - comes > 200 ? right - 100 : comes + 67;
  if (time < from) return 'ground';
  if (time >= until) return 'nothing';
  if (shift !== 0 && time >= from + 34) return time < 500 ? shift : Math.round(shift / 2);
  return clod > 0.5 || shift === 0 ? 'coarse' : 'squares';
}
