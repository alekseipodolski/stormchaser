import { saturationMixingRatio } from './moisture';
import { at, interpolate } from './numeric';
import { heightStep, liftParcel } from './parcel';
import type { Sounding } from './types';

const knot = 1852 / 3600; // m/s, by definition
const zeroCelsius = 273.15; // K
const surfaceCode = '9'; // `levelcode` of the values measured at the station

const neededTop = 6000; // m, the indices use the wind up to here
// Every sounding reports 925, 850, 700, 500, 400, 300, 250, 200, 150 and 100 hPa. The widest steps, 700 to 500 and
// 150 to 100 hPa, are about 2.7 km, so a wider gap below 100 hPa means that a level is missing.
const widestGap = { below: 16_000, gap: 3000 }; // m
const widestWindGap = { below: 3000, gap: 1000 }; // m, stricter: SRH needs the turn of the wind in the lowest 3 km

/** The sounding cannot be used. The message says what is missing. */
export class IncompleteSounding extends Error {
  override name = 'IncompleteSounding';
}

interface Values {
  z: number; p: number;         // m above sea level, Pa
  t: number; td: number;        // K
  u: number; v: number;         // m/s
}

type Row = Values & { code: string };

/** The rows of the file in SI units. A value that is not a number, "M" in the archive, becomes NaN. */
function readRows(csv: string): Row[] {
  const [header = '', ...lines] = csv.trim().split(/\r?\n/);
  const names = header.split(',');
  const find = (name: string) => {
    const index = names.indexOf(name);
    if (index === -1) throw new IncompleteSounding(`The file has no column ${name}.`);
    return index;
  };
  const code = find('levelcode');
  const [p, z, t, td, direction, speed] =
    [find('pressure_mb'), find('height_m'), find('tmpc'), find('dwpc'), find('drct'), find('speed_kts')] as const;
  return lines.map((line) => {
    const cells = line.split(',');
    const value = (index: number) => Number(cells[index] || NaN);
    const from = value(direction) * Math.PI / 180; // the wind blows from here, clockwise from north
    return {
      code: cells[code] ?? '',
      z: value(z), p: value(p) * 100,
      t: value(t) + zeroCelsius, td: value(td) + zeroCelsius,
      u: -value(speed) * knot * Math.sin(from), v: -value(speed) * knot * Math.cos(from),
    };
  });
}

const hasPlace = ({ z, p }: Row) => Number.isFinite(z + p);
const hasAir = ({ t, td }: Row) => Number.isFinite(t + td);
const hasWind = ({ u, v }: Row) => Number.isFinite(u + v);

/** Drops every row that is not above the row before it. Two such rows are one level, rounded to 1 m and 0.1 hPa. */
function distinct(rows: Row[]): Row[] {
  const kept: Row[] = [];
  for (const row of rows) {
    const below = kept.at(-1);
    if (!below || (row.z > below.z && row.p < below.p)) kept.push(row);
  }
  return kept;
}

const column = (rows: Row[], key: keyof Values) => Float64Array.from(rows, (row) => row[key]);

function checkGaps(what: string, z: Float64Array, { below, gap }: { below: number; gap: number }): void {
  for (let i = 1; i < z.length && at(z, i - 1) < below; i++) {
    if (at(z, i) - at(z, i - 1) > gap) {
      throw new IncompleteSounding(`There is no ${what} between ${at(z, i - 1)} and ${at(z, i)} m above ground.`);
    }
  }
}

/**
 * Reads one sounding from the archive of Iowa State University, https://mesonet.agron.iastate.edu/archive/raob, in the
 * CSV format of its raob.py. Throws an IncompleteSounding if the indices could not be computed or would be wrong.
 *
 * Many rows have only a temperature or only a wind. The result has a level for each of them, and the missing values are
 * interpolated between the nearest rows that have them, linearly with height, as everywhere in this module. For the wind
 * these are the components, for the moisture the dew point. The result ends where the temperature or the wind ends.
 */
export function parseSounding(csv: string): Sounding {
  const rows = readRows(csv);
  const [surface, ...others] = rows.filter(({ code }) => code === surfaceCode);
  if (!surface) throw new IncompleteSounding('There is no surface row.');
  if (others.length > 0) throw new IncompleteSounding('There is more than one surface row: the file has to hold one sounding.');
  if (!(hasPlace(surface) && hasAir(surface) && hasWind(surface))) {
    throw new IncompleteSounding('The surface row lacks pressure, height, temperature, dew point or wind.');
  }

  // Mandatory pressures below the ground are in the file too, with a computed height.
  const aloft = rows
    .filter((row) => hasPlace(row) && (hasAir(row) || hasWind(row)) && row.z > surface.z && row.p < surface.p)
    .toSorted((a, b) => a.z - b.z || b.p - a.p);
  const all = [surface, ...aloft].map((row) => ({ ...row, z: row.z - surface.z }));
  all.forEach((row, i) => {
    const below = all[i - 1];
    if (below && row.p > below.p) throw new IncompleteSounding(`The pressure rises between ${below.z} and ${row.z} m above ground.`);
  });

  const air = distinct(all.filter(hasAir));
  const wind = distinct(all.filter(hasWind));
  const top = Math.min(air.at(-1)?.z ?? 0, wind.at(-1)?.z ?? 0);
  if (top < neededTop) throw new IncompleteSounding(`Temperature and wind reach ${top} m above ground, ${neededTop} m are needed.`);

  const airZ = column(air, 'z');
  const windZ = column(wind, 'z');
  checkGaps('temperature with dew point', airZ, widestGap);
  checkGaps('wind', windZ, widestGap);
  checkGaps('wind', windZ, widestWindGap);

  const levels = distinct(all).filter(({ z }) => z <= top);
  const z = column(levels, 'z');
  const p = column(levels, 'p');
  const fill = (from: Row[], key: keyof Values) => {
    const [heights, values] = [column(from, 'z'), column(from, key)];
    return z.map((height) => interpolate(height, heights, values));
  };
  // At the dew point the air is saturated, so its mixing ratio there is that of the unsaturated air.
  const qv = fill(air, 'td').map((dewPoint, i) => saturationMixingRatio(dewPoint, at(p, i)));
  const sounding = { z, p, t: fill(air, 't'), qv, u: fill(wind, 'u'), v: fill(wind, 'v') };

  const { el } = liftParcel(sounding);
  if (el !== null && el + heightStep >= top) {
    throw new IncompleteSounding(`Temperature and wind end at ${top} m above ground, where the parcel still rises: CAPE would be cut off.`);
  }
  return sounding;
}
