import type { DayIndices, Vec2 } from '../atmosphere/types';
import { tornadoChance } from '../config/storm';
import { tornadoProbability } from '../storm/phases';
import type { StormSim, StormState } from '../storm/types';
import { funnelRadius, touchdownSpeed } from '../storm/vortex';
import { element } from '../game/element';
import { radialVelocity, sampleWind } from './layers';
import type { Sampling } from './layers';
import { reflectivity } from '../storm/reflectivity';
import { formatTime } from '../storm/timeline';
import type { Timeline } from '../storm/timeline';

export type Facts = Record<string, string>;

/** A list of names and values. The first call sets the names; later ones change only the values, so nothing jumps. */
export function factList() {
  const list = element('dl');
  const values = new Map<string, HTMLElement>();
  return {
    element: list,
    show(facts: Facts) {
      for (const [name, text] of Object.entries(facts)) {
        let value = values.get(name);
        if (!value) {
          value = element('dd');
          values.set(name, value);
          list.append(element('dt', {}, name), value);
        }
        if (value.textContent !== text) value.textContent = text;
      }
    },
  };
}

const speed = (value: number) => `${value.toFixed(1)} m/s (${Math.round(value * 3.6)} km/h)`;

/** Degrees clockwise from north. */
function bearing(east: number, north: number): string {
  const degrees = Math.round(Math.atan2(east, north) * 180 / Math.PI);
  return `${(degrees + 360) % 360}°`;
}

const kilometers = (value: number) => `${(Math.abs(value) / 1000).toFixed(2)} km`;

/** "12.34 km E, 0.40 km S" */
function place([east, north]: Vec2): string {
  return `${kilometers(east)} ${east < 0 ? 'W' : 'E'}, ${kilometers(north)} ${north < 0 ? 'S' : 'N'}`;
}

function describeFunnel({ tornado }: StormState): string {
  if (!tornado) return '–';
  const { base, vm, rm } = tornado;
  const atGround = funnelRadius(0, base, vm, rm);
  if (atGround > 0) return `on the ground, radius ${Math.round(atGround)} m there`;
  // The pressure deficit at the axis equals a rise by this height: base * (vm / touchdownSpeed)².
  const tip = base * (1 - (vm / touchdownSpeed(base)) ** 2);
  return `ends ${Math.round(tip)} m above the ground`;
}

export function describeStorm(state: StormState, step: number, timeline: Timeline): Facts {
  const { phase, phaseProgress, cycle, pos, motion, mesoV, mesoR, rfd, tornado } = state;
  return {
    'Time': `${formatTime(step)} of ${formatTime(timeline.end)}`,
    'Phase': `${phase}, ${Math.round(phaseProgress * 100)}%`,
    'Mesocyclone': mesoV > 0 ? `${mesoV.toFixed(1)} m/s at ${(mesoR / 1000).toFixed(1)} km, no. ${cycle + 1} of ${timeline.cycles}` : 'none',
    'RFD': `${Math.round(rfd * 100)}%`,
    'Position': place(pos),
    'Motion': `${speed(Math.hypot(...motion))} toward ${bearing(...motion)}`,
    'Tornado, vm': tornado ? speed(tornado.vm) : 'none',
    'Tornado, rm': tornado ? `${Math.round(tornado.rm)} m` : '–',
    'Funnel': describeFunnel(state),
  };
}

const wind = new Float64Array(3);

export function describePoint(storm: StormSim, state: StormState, sampling: Sampling, [east, north]: Vec2): Facts {
  const p = [east, north, sampling.height] as const;
  const { rain, hail } = storm.precipAt(p);
  const dbz = reflectivity(rain, hail);
  sampleWind(storm, state, sampling, p, wind);
  const [u = NaN, v = NaN, w = NaN] = wind;
  return {
    'From center': place([east - state.pos[0], north - state.pos[1]]),
    'Wind': `${speed(Math.hypot(u, v))} from ${bearing(-u, -v)}`,
    'Vertical': `${Math.abs(w).toFixed(1)} m/s ${w < 0 ? 'down' : 'up'}`,
    'Radial': sampling.layer === 'radial'
      ? `${Math.abs(radialVelocity(sampling.radar, p, wind)).toFixed(1)} m/s ${radialVelocity(sampling.radar, p, wind) < 0 ? 'toward' : 'away from'} the radar`
      : 'only with that layer',
    'Rain': `${rain.toFixed(1)} mm/h`,
    'Hail': hail > 0 ? `${hail.toFixed(0)} mm` : 'none',
    'Reflectivity': dbz > 0 ? `${dbz.toFixed(0)} dBZ` : 'none',
    'Pressure drop': `${(storm.pressureDeficitAt(p) / 100).toFixed(1)} hPa, tornado only`,
  };
}

const height = (value: number | null) => value === null ? 'none' : `${Math.round(value)} m`;

/** The chance of a tornado under each mesocyclone, all of which are strong enough on a day with an LFC. */
function chance({ stp, lfc }: DayIndices): string {
  return lfc === null ? '0%' : `${Math.round(tornadoProbability(stp, tornadoChance.minMesoSpeed) * 100)}%`;
}

export function describeDay(indices: DayIndices): Facts {
  const { cape, cin, lcl, lfc, el, shear6, srh1, srh3, stp } = indices;
  return {
    'CAPE, CIN': `${Math.round(cape)}, ${Math.round(cin)} J/kg`,
    'LCL, LFC, EL': [lcl, lfc, el].map(height).join(', '),
    'Shear 0–6 km': `${shear6.toFixed(1)} m/s`,
    'SRH 1, 3 km': `${Math.round(srh1)}, ${Math.round(srh3)} m²/s²`,
    'STP': stp.toFixed(2),
    'Tornado chance': `${chance(indices)} per mesocyclone`,
  };
}

/** What happens in the run, in one sentence. */
export function describeRun({ tornadoes, cycles, cutOff }: Timeline, indices: DayIndices): string {
  if (indices.lfc === null) return 'No storm on this day: the air never rises by itself (no LFC), so nothing rotates.';
  const mesocyclones = `${cycles} mesocyclone${cycles === 1 ? '' : 's'}`;
  const outcome = tornadoes.length === 0 ? `No tornado in this run: ${mesocyclones}, each with a chance of ${chance(indices)}.`
    : `${tornadoes.length} tornado${tornadoes.length === 1 ? '' : 'es'} from ${mesocyclones}.`;
  return cutOff ? `${outcome} The storm lives on, but the viewer stops here.` : outcome;
}
