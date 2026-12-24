export type Vec2 = readonly [east: number, north: number];
export type Vec3 = readonly [east: number, north: number, up: number];

export interface Sounding {     // arrays of equal length, height increases
  z: Float64Array;              // m above ground
  p: Float64Array;              // Pa
  t: Float64Array;              // K
  qv: Float64Array;             // kg/kg
  u: Float64Array;              // m/s
  v: Float64Array;              // m/s
}

export interface DayIndices {
  cape: number; cin: number;    // J/kg, cin is negative
  lcl: number; lfc: number | null; el: number | null;   // m
  shear6: number;               // m/s
  srh1: number; srh3: number;   // m²/s²
  motion: Vec2;                 // m/s
  stp: number;
}
