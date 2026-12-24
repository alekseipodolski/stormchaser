// Constants of docs/SPEC.md section 4. g, Rd and Rv are the defaults of the CM1 cloud model,
// https://github.com/NCAR/CM1, src/constants.F. cp and Lv are rounded: CM1 has 1005.7 and 2.501e6.
// reference/golden.json is computed with exactly these numbers.

export const g = 9.81; // m/s²
export const Rd = 287.04; // J/(kg K), dry air
export const Rv = 461.5; // J/(kg K), water vapor
export const cp = 1005; // J/(kg K), dry air at constant pressure
export const Lv = 2.5e6; // J/kg, vaporization at 0 °C, used at every temperature
export const eps = Rd / Rv;
export const p0 = 1e5; // Pa, reference pressure of the potential temperature
