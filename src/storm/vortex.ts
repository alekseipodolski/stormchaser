import { g } from '../atmosphere/constants';
import { at } from '../atmosphere/numeric';

// The Burgers-Rott vortex, docs/SPEC.md section 5, as functions of x = r / rm, which is not negative.
//
// Profile: V. T. Wood and L. W. White, "A skirted Rankine combined vortex model", eq. 6,
// https://ams.confex.com/ams/pdfpapers/141522.pdf. They take it from Davies-Jones and Wood (2006) and round the numbers
// below to K = 1.2564 and 1.398.
//
// Pressure: the cyclostrophic balance dp/dr = rho V² / r with constant density, integrated inward from infinity:
// V. T. Wood, R. L. Tanamachi and L. W. White, "A parametric wind-pressure relationship for concentric cyclostrophic
// vortices", eq. 2 and 3, https://ams.confex.com/ams/27SLS/webprogram/Handout/Paper252343/sls27conf_4-7nov2014.pdf.

/** Puts the maximum of the speed at x = 1. The derivative is zero there if exp(A) = 1 + 2A. */
const A = 1.2564312086261695;
/** Makes the maximum 1. Far away the speed is `scale / x`. */
const scale = 1 + 1 / (2 * A);
/** Air density, kg/m³. In the generated days p / (Rd Tv) is 1.15 at the ground and 1.03 to 1.08 at the cloud base. */
const rho = 1.1;

/** `tangentialShare(x) / x` for the square of x. Unlike the speed it needs no direction at the axis, where it is `scale * A`. */
export function angularShare(xSquared: number): number {
  return xSquared === 0 ? scale * A : -scale * Math.expm1(-A * xSquared) / xSquared;
}

/** Tangential speed as a share of its maximum `vm`. */
export function tangentialShare(x: number): number {
  return x * angularShare(x * x);
}

// Beyond the table the factor 1 - exp(-A x²) is taken as 1. At x = 5 it differs from 1 by 2e-14.
const tableEnd = 5;
const cells = 511; // between 512 points
const cell = tableEnd / cells;

/** `deficitShare` for a speed of exactly `scale / x`. */
function tail(x: number): number {
  return scale * scale / (2 * x * x);
}

function slope(x: number): number {
  return x === 0 ? 0 : tangentialShare(x) ** 2 / x;
}

/** `deficitShare` at x = i * cell, integrated from the end inward with Simpson's rule. */
const table = new Float64Array(cells + 1);
table[cells] = tail(tableEnd);
for (let i = cells - 1; i >= 0; i--) {
  table[i] = at(table, i + 1) + cell / 6 * (slope(i * cell) + 4 * slope((i + 0.5) * cell) + slope((i + 1) * cell));
}
const centralShare = at(table, 0);

/** For the same formulas on the GPU, src/render/wind-nodes.ts. */
export const vortexProfile = { A, scale, rho, table, tableEnd, centralShare } as const;

/**
 * Pressure deficit as a share of rho * vm²: the integral of (V/vm)² / x from x to infinity. Linear between the points
 * of the table, as a texture lookup on the GPU would be.
 */
export function deficitShare(x: number): number {
  const position = x / cell;
  if (position >= cells) return tail(x);
  const i = Math.floor(position);
  const value = at(table, i);
  return value + (at(table, i + 1) - value) * (position - i);
}

/** The x where `deficitShare` has this value, more than 0 and less than at the axis. */
export function radiusOfDeficit(share: number): number {
  if (share <= at(table, cells)) return scale / Math.sqrt(2 * share);
  let inner = 0;
  let outer = cells;
  while (outer - inner > 1) {
    const middle = (inner + outer) >> 1;
    if (at(table, middle) > share) inner = middle;
    else outer = middle;
  }
  const value = at(table, inner);
  return cell * (inner + (value - share) / (value - at(table, outer)));
}

/** How far the pressure at the distance `r`, m, is below that of the surroundings, Pa. `rm` is more than 0. */
export function pressureDeficit(r: number, vm: number, rm: number): number {
  return rho * vm * vm * deficitShare(r / rm);
}

/**
 * Radius of the funnel at the height `z`, m, or 0 if there is none. Cloud exists where vm² * deficitShare(r / rm) is
 * more than g * (base - z): the vortex lowers the pressure as much as a rise to the cloud base would.
 *
 * P. Dergarabedian and F. Fendell, "Analytic studies of local-severe-storm observables by satellites", NASA CR-2830
 * (1977), eq. 14 without the radial and vertical wind, https://ntrs.nasa.gov/citations/19770021749.
 *
 * Toward the base the radius grows without limit, and from the base up the condition holds at every distance. The result
 * there is Infinity: that is the wall cloud, and its own radius has to limit the funnel.
 */
export function funnelRadius(z: number, base: number, vm: number, rm: number): number {
  if (z >= base) return Infinity;
  const needed = g * (base - z) / (vm * vm);
  return needed < centralShare ? rm * radiusOfDeficit(needed) : 0;
}

/** The maximum tangential speed above which the funnel reaches the ground, m/s. Eq. 18 of the same report. */
export function touchdownSpeed(base: number): number {
  return Math.sqrt(g * base / centralShare);
}
