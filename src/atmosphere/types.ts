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

/** Parameters of the hodograph of a generated day, m/s; the formula is in docs/SPEC.md, section 4. */
export interface Hodograph {
  u0: number; v0: number;       // wind at the ground
  L: number;                    // size of the turn in the lowest 2 km
  S: number;                    // westerly shear above 2 km
}

export interface GeneratedDay {
  qv0: number;                  // moisture at the ground, kg/kg
  hodograph: Hodograph;
  overcast?: boolean;           // low cloud covers the sky around the storm; it is only drawn and does not change the storm. false without it
  wrapped?: boolean;            // rain hides the tornado from most sides (an HP supercell); false without it
}
