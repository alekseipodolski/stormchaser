import type { LocalTime } from '../../atmosphere/sun';
import { loading as config } from '../../config/loading';

/** What a camera writes into its picture: drawings of square points. */
export interface Drawing {
  readonly width: number;
  readonly height: number;
  readonly isLit: (x: number, y: number) => boolean;
}

/** The triangle of the camera that plays, in the points of the letters. One point higher than they are, see `half` in early.ts. */
const play = [
  '##......',
  '####....',
  '######..',
  '########',
  '########',
  '######..',
  '####....',
  '##......',
];

export const playSign: Drawing = { width: 8, height: play.length, isLit: (x, y) => play[y]?.[x] === '#' };

/** Letters of 5 x 7 points. A word is a line from point to point, each written as x and y. */
const strokes: Record<string, string> = {
  0: '103041453616050110', 1: '112026 1636', 2: '01103041420646', 3: '0110304142334445361605 1333', 4: '36300444', 5: '400002334445361605',
  6: '30100105163645443303', 7: '00404116', 8: '103041423313020110 130405163645443313', 9: '16364541301001021343', ':': '2222 2525',
  A: '0602204246 0444', B: '06003041423303 3344453606', C: '4130100105163645', D: '06003041453606', E: '40000646 0333', F: '400006 0333',
  G: '41301001051636454323', J: '4045361605', L: '000646', M: '0600234046', N: '06004640', O: '103041453616050110', P: '06003041423303',
  R: '06003041423303 2346', S: '4130100102134445361605', T: '0040 2026', U: '000516364540', V: '002640', Y: '002340 2326',
};
const months = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const letter = { width: 5, height: 7, step: 6 };

export function write(text: string): Drawing {
  const lit = new Set<string>();
  for (const [n, sign] of [...text].entries()) {
    for (const stroke of strokes[sign]?.split(' ') ?? []) {
      const points = stroke.match(/../g)?.map((point) => [Number(point[0]), Number(point[1])] as const) ?? [];
      for (const [i, [x, y]] of points.entries()) {
        const [toX, toY] = points[i + 1] ?? [x, y];
        const length = Math.max(Math.abs(toX - x), Math.abs(toY - y), 1);
        for (let at = 0; at <= length; at++) lit.add(`${n * letter.step + Math.round(x + (toX - x) * at / length)},${Math.round(y + (toY - y) * at / length)}`);
      }
    }
  }
  return { width: text.length * letter.step - 1, height: letter.height, isLit: (x, y) => lit.has(`${x},${y}`) };
}

/** Time and day of the game as a camera writes them, without a year. */
export function cameraDate({ month, day, hour }: LocalTime): [string, string] {
  const minutes = Math.round(hour * 60);
  const hours = Math.floor(minutes / 60);
  return [`${hours < 12 ? 'AM' : 'PM'} ${hours % 12 || 12}:${String(minutes % 60).padStart(2, '0')}`, `${months[month - 1]} ${day}`];
}

export const rowLength = Object.values(config.row).reduce<number>((sum, share) => sum + share, 0);

/** The row like the volume of a camera: `lit` rectangles, and a line of points for the rest. */
export const rowSign = (lit: number): Drawing => ({
  width: rowLength * 3 - 1, height: letter.height, isLit: (x, y) => x % 3 < 2 && (Math.floor(x / 3) < lit || y === 3),
});

/** A point as whole pixels of the screen, so that every edge is sharp. px of the page. */
export const pointSize = (isSmall: boolean) => Math.round((isSmall ? config.point.small : config.point.usual) * devicePixelRatio) / devicePixelRatio;

/**
 * Draws with exactly the pixels of the screen, nothing is scaled. At a ratio such as 1.5 the canvas becomes wider, in steps of 4 px, because
 * only then its edges lie on whole pixels too. The drawing keeps to the lower corner on its side.
 */
export function draw(canvas: HTMLCanvasElement, { width, height, isLit }: Drawing, point: number, side: 'left' | 'right' = 'left'): void {
  const pixels = Math.round(point * devicePixelRatio);
  const box = (points: number) => {
    const size = points * pixels / devicePixelRatio;
    return Number.isInteger(devicePixelRatio) ? size : Math.ceil(size / 4) * 4;
  };
  Object.assign(canvas, { width: Math.round(box(width) * devicePixelRatio), height: Math.round(box(height) * devicePixelRatio) });
  Object.assign(canvas.style, { width: `${box(width)}px`, height: `${box(height)}px` });
  const pen = canvas.getContext('2d');
  if (!pen) return;
  const left = side === 'right' ? canvas.width - width * pixels : 0;
  const top = canvas.height - height * pixels;
  pen.fillStyle = '#fff';
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) if (isLit(x, y)) pen.fillRect(left + x * pixels, top + y * pixels, pixels, pixels);
  }
}
