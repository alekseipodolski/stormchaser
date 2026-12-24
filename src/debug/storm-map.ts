import type { Vec2 } from '../atmosphere/types';
import { precipitationMap } from '../config/precipitation';
import { viewer as config } from '../config/viewer';
import type { StormSim, StormState, TornadoState } from '../storm/types';
import { funnelRadius } from '../storm/vortex';
import { sampleWind } from './layers';
import type { Sampling } from './layers';
import { multiples, roundStep, toGround, toScreen } from './map-view';
import type { MapView } from './map-view';
import type { Timeline } from './timeline';

export interface Marks {
  arrows: boolean;
  storm: boolean;       // mesocyclone and tornado
  tracks: boolean;
}

export interface MapPicture {
  readonly storm: StormSim;
  readonly state: StormState;
  readonly step: number;
  readonly timeline: Timeline;
  readonly view: MapView;
  readonly sampling: Sampling;
  readonly marks: Marks;
  /** Point of the ground that arrows are counted from. */
  readonly anchor: Vec2;
  /** The colored layer, one pixel per value. */
  readonly layer: HTMLCanvasElement | null;
  /** Point of the map to mark, CSS pixels. */
  readonly cross: readonly [x: number, y: number] | null;
}

const ink = '#ffffff';
const casing = 'rgb(8 11 14 / 85%)';
const tornadoColor = '#ff5a5f';

/** Where the axis of the tornado is at this height. Above the base it is vertical. */
export function axisAt({ pos, topOffset, base }: TornadoState, height: number): Vec2 {
  const share = Math.min(height / base, 1);
  return [pos[0] + topOffset[0] * share, pos[1] + topOffset[1] * share];
}

export function drawMap(context: CanvasRenderingContext2D, picture: MapPicture): void {
  const { view, layer, marks } = picture;
  context.fillStyle = '#0d1114';
  context.fillRect(0, 0, view.width, view.height);
  if (layer) {
    context.imageSmoothingEnabled = false;
    context.drawImage(layer, 0, 0, layer.width * config.cell, layer.height * config.cell);
  }
  context.lineCap = 'round';
  context.lineJoin = 'round';
  context.font = '11px system-ui, sans-serif';
  const labels = drawGrid(context, view);
  if (picture.sampling.layer === 'reflectivity') drawPrecipitationEdge(context, picture);
  if (marks.tracks) drawTracks(context, picture);
  const arrowScale = marks.arrows ? drawArrows(context, picture) : null;
  if (marks.storm) drawStorm(context, picture);
  if (picture.sampling.layer === 'radial') drawRadar(context, picture);
  for (const { text, x, y } of labels) label(context, text, x, y);
  if (picture.cross) drawCross(context, picture.cross);
  drawScale(context, view, arrowScale);
}

function drawCross(context: CanvasRenderingContext2D, [x, y]: readonly [x: number, y: number]): void {
  context.beginPath();
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
    context.moveTo(x + 4 * dx, y + 4 * dy);
    context.lineTo(x + 9 * dx, y + 9 * dy);
  }
  stroke(context, 1);
}

/** Draws the lines with a dark edge, so that they are visible on every color of the layers. */
function stroke(context: CanvasRenderingContext2D, width: number, dash: number[] = [], color = ink): void {
  context.setLineDash(dash);
  context.strokeStyle = casing;
  context.lineWidth = width + 2.5;
  context.stroke();
  context.strokeStyle = color;
  context.lineWidth = width;
  context.stroke();
  context.setLineDash([]);
}

function label(context: CanvasRenderingContext2D, text: string, x: number, y: number, align: CanvasTextAlign = 'left'): void {
  context.textAlign = align;
  context.lineWidth = 3;
  context.strokeStyle = casing;
  context.strokeText(text, x, y);
  context.fillStyle = ink;
  context.fillText(text, x, y);
}

/** 1500 is "1.5 km", 200 is "200 m". */
export function formatLength(length: number): string {
  return length < 1000 ? `${Math.round(length)} m` : `${Number((length / 1000).toFixed(length < 10_000 ? 1 : 0))} km`;
}

/** Distance from the start of the storm along one axis: "12 km E". */
function gridLabel(position: number, step: number, [positive, negative]: readonly [string, string]): string {
  if (Math.round(position) === 0) return '0';
  const digits = Math.max(0, -Math.floor(Math.log10(step / 1000)));
  return `${(Math.abs(position) / 1000).toFixed(digits)} km ${position > 0 ? positive : negative}`;
}

/** Returns the labels of the lines, which go on top of everything else. */
function drawGrid(context: CanvasRenderingContext2D, view: MapView): { text: string; x: number; y: number }[] {
  const step = roundStep(90 * view.scale);
  const [west, north] = toGround(view, 0, 0);
  const [east, south] = toGround(view, view.width, view.height);
  const columns = multiples(step, west, east).map((position) => ({ position, x: toScreen(view, [position, 0])[0] }));
  const rows = multiples(step, south, north).map((position) => ({ position, y: toScreen(view, [0, position])[1] }));
  context.beginPath();
  for (const { x } of columns) {
    context.moveTo(x, 0);
    context.lineTo(x, view.height);
  }
  for (const { y } of rows) {
    context.moveTo(0, y);
    context.lineTo(view.width, y);
  }
  context.strokeStyle = 'rgb(255 255 255 / 16%)';
  context.lineWidth = 1;
  context.stroke();
  return [
    ...columns.filter(({ x }) => x > 90 && x < view.width - 270)
      .map(({ position, x }) => ({ text: gridLabel(position, step, ['E', 'W']), x: x + 4, y: view.height - 6 })),
    ...rows.filter(({ y }) => y > 16 && y < view.height - 24)
      .map(({ position, y }) => ({ text: gridLabel(position, step, ['N', 'S']), x: 6, y: y - 4 })),
  ];
}

/** Outside this square the model has no precipitation at all, so an echo that reaches it is cut off. */
function drawPrecipitationEdge(context: CanvasRenderingContext2D, { state: { pos }, view }: MapPicture): void {
  const { west, south, cells, spacing } = precipitationMap;
  const size = (cells - 1) * spacing;
  const [x, y] = toScreen(view, [pos[0] + west, pos[1] + south + size]);
  context.beginPath();
  context.rect(x, y, size / view.scale, size / view.scale);
  context.strokeStyle = 'rgb(255 255 255 / 55%)';
  context.lineWidth = 1;
  context.setLineDash([1, 5]);
  context.stroke();
  context.setLineDash([]);
}

function drawTracks(context: CanvasRenderingContext2D, { timeline, step, state, view }: MapPicture): void {
  const now = { step, pos: state.pos, tornado: state.tornado !== null };
  const points = [...timeline.track.filter((point) => point.step < step), now];
  context.beginPath();
  for (const { pos } of points) context.lineTo(...toScreen(view, pos));
  stroke(context, 1.5, [2, 5]);

  context.beginPath();
  for (const [i, { pos }] of points.entries()) {
    if (points[i - 1]?.tornado) context.lineTo(...toScreen(view, pos));
    else context.moveTo(...toScreen(view, pos));
  }
  stroke(context, 4, [], tornadoColor);
}

interface ArrowScale {
  readonly speed: number;       // m/s
  readonly pixels: number;      // length of an arrow for this speed
}

function drawArrows(context: CanvasRenderingContext2D, { storm, state, sampling, view, anchor }: MapPicture): ArrowScale {
  const spacing = roundStep(config.arrowSpacing * view.scale);
  const [west, north] = toGround(view, 0, 0);
  const [east, south] = toGround(view, view.width, view.height);
  const wind = new Float64Array(3);
  const arrows: { x: number; y: number; u: number; v: number }[] = [];
  let fastest = 0;
  for (const dx of multiples(spacing, west - anchor[0], east - anchor[0])) {
    for (const dy of multiples(spacing, south - anchor[1], north - anchor[1])) {
      const point: Vec2 = [anchor[0] + dx, anchor[1] + dy];
      sampleWind(storm, state, sampling, [...point, sampling.height], wind);
      const [u = NaN, v = NaN] = wind;
      const [x, y] = toScreen(view, point);
      arrows.push({ x, y, u, v });
      fastest = Math.max(fastest, Math.hypot(u, v));
    }
  }
  const speed = config.arrowSpeeds.find((limit) => limit >= fastest) ?? fastest;
  const scale = { speed, pixels: Math.min(spacing / view.scale, config.longestArrow) };
  const perSpeed = scale.pixels / speed;
  context.beginPath();
  for (const { x, y, u, v } of arrows) addArrow(context, x - u * perSpeed / 2, y + v * perSpeed / 2, u * perSpeed, -v * perSpeed);
  stroke(context, 1.2);
  return scale;
}

function addArrow(context: CanvasRenderingContext2D, x: number, y: number, dx: number, dy: number): void {
  const length = Math.hypot(dx, dy);
  if (length < 1) return;
  const head = Math.min(5, length / 2) / length;
  const tipX = x + dx;
  const tipY = y + dy;
  context.moveTo(x, y);
  context.lineTo(tipX, tipY);
  context.moveTo(tipX - (dx + dy * 0.6) * head, tipY - (dy - dx * 0.6) * head);
  context.lineTo(tipX, tipY);
  context.lineTo(tipX - (dx - dy * 0.6) * head, tipY - (dy + dx * 0.6) * head);
}

function addCircle(context: CanvasRenderingContext2D, x: number, y: number, radius: number): void {
  context.moveTo(x + radius, y);
  context.arc(x, y, radius, 0, 2 * Math.PI);
}

function drawStorm(context: CanvasRenderingContext2D, { state, view, sampling }: MapPicture): void {
  const { pos, mesoR, mesoV, tornado } = state;
  if (mesoV > 0) {
    const [x, y] = toScreen(view, pos);
    const radius = mesoR / view.scale;
    context.beginPath();
    addCircle(context, x, y, radius);
    stroke(context, 2);
    if (radius > 30) label(context, 'Mesocyclone', x, y - radius - 7, 'center');
  }
  if (!tornado) return;

  const [groundX, groundY] = toScreen(view, tornado.pos);
  const [x, y] = toScreen(view, axisAt(tornado, sampling.height));
  const core = tornado.rm / view.scale;
  if (core < config.minCircle) {
    context.beginPath();
    context.moveTo(groundX, groundY + 6);
    context.lineTo(groundX - 7, groundY - 6);
    context.lineTo(groundX + 7, groundY - 6);
    context.closePath();
    stroke(context, 1.5);
    context.fillStyle = tornadoColor;
    context.fill();
    label(context, 'Tornado', groundX + 11, groundY + 4);
    return;
  }
  const funnel = funnelRadius(sampling.height, tornado.base, tornado.vm, tornado.rm);
  if (funnel > 0 && funnel < Infinity) {
    context.beginPath();
    addCircle(context, x, y, funnel / view.scale);
    context.fillStyle = 'rgb(255 255 255 / 30%)';
    context.fill();
    stroke(context, 1.5);
  }
  context.beginPath();
  addCircle(context, x, y, core);
  stroke(context, 2, [6, 5]);
  label(context, 'Strongest wind', x, y - Math.max(core, funnel < Infinity ? funnel / view.scale : 0) - 7, 'center');

  // The axis from the ground up to the base, seen from above.
  const [topX, topY] = toScreen(view, axisAt(tornado, tornado.base));
  context.beginPath();
  context.moveTo(groundX - 5, groundY);
  context.lineTo(groundX + 5, groundY);
  context.moveTo(groundX, groundY - 5);
  context.lineTo(groundX, groundY + 5);
  context.moveTo(groundX, groundY);
  context.lineTo(topX, topY);
  stroke(context, 1.5);
}

function drawRadar(context: CanvasRenderingContext2D, { sampling: { radar }, view }: MapPicture): void {
  const [x, y] = toScreen(view, radar);
  if (x >= 0 && x <= view.width && y >= 0 && y <= view.height) {
    context.beginPath();
    context.rect(x - 5, y - 5, 10, 10);
    stroke(context, 2);
    label(context, 'Radar', x + 11, y + 4);
    return;
  }
  // Outside the map: an arrow at the edge.
  const dx = x - view.width / 2;
  const dy = y - view.height / 2;
  const distance = Math.hypot(dx, dy);
  const reach = Math.min((view.width / 2 - 40) / Math.abs(dx), (view.height / 2 - 48) / Math.abs(dy));
  const tipX = view.width / 2 + dx * reach;
  const tipY = view.height / 2 + dy * reach;
  context.beginPath();
  addArrow(context, tipX - dx / distance * 22, tipY - dy / distance * 22, dx / distance * 22, dy / distance * 22);
  stroke(context, 2.5);
  label(context, `Radar, ${formatLength(distance * view.scale)}`, tipX + (tipX > view.width - 120 ? -30 : 14), tipY - 6,
    tipX > view.width - 120 ? 'right' : 'left');
}

function drawScale(context: CanvasRenderingContext2D, view: MapView, arrows: ArrowScale | null): void {
  const length = roundStep(50 * view.scale);
  const pixels = length / view.scale;
  const left = view.width - 200;
  const right = view.width - 10;
  const y = view.height - 10;
  context.fillStyle = 'rgb(18 22 26 / 88%)';
  context.fillRect(left - 10, y - (arrows ? 38 : 18), 210, arrows ? 48 : 28);
  context.beginPath();
  context.moveTo(left, y - 8);
  context.lineTo(left, y - 3);
  context.lineTo(left + pixels, y - 3);
  context.lineTo(left + pixels, y - 8);
  if (arrows) addArrow(context, left, y - 25, arrows.pixels, 0);
  context.strokeStyle = ink;
  context.lineWidth = 1.5;
  context.stroke();
  context.fillStyle = ink;
  context.textAlign = 'right';
  context.fillText(formatLength(length), right, y - 2);
  if (arrows) context.fillText(`${arrows.speed} m/s`, right, y - 21);
}
