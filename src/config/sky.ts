// The sky, the sun and the exposure, docs/SPEC.md section 10. Lengths in m, coefficients in 1/m, light in kilolux
// and kilocandelas per m². Colors are linear sRGB: red, green, blue.

type Rgb = readonly [red: number, green: number, blue: number];

/** Where the sun is computed for: the middle of Kansas. The game area is so small that one place is enough. */
export const place = {
  latitude: 38.5, // TUNE, degrees north
  longitude: -98.5, // TUNE, degrees east
} as const;

/** Civil time in Kansas, with daylight saving time, when the address has no `date` or `time`. */
export const startTime = {
  year: 2016, // TUNE. The moon is full on May 21 and rises about 20:40 in Kansas, when the sun sets. The sounding is still that of May 24
  month: 5, // TUNE
  day: 21, // TUNE
  hour: 18.5, // TUNE, late afternoon: the sun is 24 degrees high in the west
} as const;

/**
 * The clear air. Unless marked TUNE, the numbers are those of Table 1 and section 4 of Hillaire (2020),
 * https://doi.org/10.1111/cgf.14050, who has them from Bruneton (2017), https://doi.org/10.1109/TVCG.2016.2622272.
 *
 * Their red and green, [5.802e-6, 13.558e-6] and [0.65e-6, 1.881e-6] for the ozone, belong to the single wavelengths 680
 * and 550 nm. The eye sees red closer to 600 nm, so with them a low sun was up to twice too red and dusk was purple.
 * The values here were fitted to the same model computed for 15 wavelengths, see docs/SPEC.md section 10.
 */
export const air = {
  planetRadius: 6_360_000,
  /** Height where the atmosphere ends. */
  top: 100_000,
  rayleigh: { scattering: [6.92e-6, 14.4e-6, 33.1e-6] as Rgb, scaleHeight: 8000 }, // TUNE, see above
  /** Ozone only absorbs. Its density is a triangle around `height`, zero `halfWidth` away from it. */
  ozone: {
    absorption: [2.49e-6, 1.77e-6, 0.085e-6] as Rgb, // TUNE, see above
    height: 25_000,
    halfWidth: 15_000,
  },
} as const;

/** The haze of a day, the same for all colors. Its density falls with the height as an exponential. */
export interface HazeOfDay {
  readonly scattering: number;
  readonly absorption: number;
  readonly scaleHeight: number;
  /** Mean cosine of the angle of scattering. */
  readonly asymmetry: number;
}

/**
 * Hillaire has scattering 3.996e-6 and scale height 1200, which is very clean air with a visual range of 220 km. Before a
 * storm the air of the plains is moist, and its haze lies in the lowest 1 to 2 km. So on hazy days it is dense and low:
 * the horizon gets white, and high up the sky stays blue, as the author asked on 2026-12-26.
 *
 * The absorption of the clear day is a tenth of the extinction as in Bruneton (2017). Moist haze is mostly water: it absorbs
 * less and sends more light aside, so it is white and not gray also away from the sun. Visual ranges at the ground, by Koschmieder:
 */
export const hazeDays = {
  clear: { scattering: 22.5e-6, absorption: 2.5e-6, scaleHeight: 2000, asymmetry: 0.8 }, // TUNE, about 100 km
  usual: { scattering: 78e-6, absorption: 2e-6, scaleHeight: 1300, asymmetry: 0.65 }, // TUNE, about 40 km
  thick: { scattering: 156e-6, absorption: 4e-6, scaleHeight: 1100, asymmetry: 0.65 }, // TUNE, about 20 km
} as const satisfies Record<string, HazeOfDay>;
export type HazeKind = keyof typeof hazeDays;

/** Moisture at the ground, kg/kg, of the days above. Between them the haze changes evenly, beyond them it stays. */
export const hazeMoisture = { clear: 0.0125, usual: 0.014, thick: 0.0155 } as const; // TUNE

/**
 * Mean color of the ground from far away. The light that it reflects brightens the sky from below, and beyond the
 * edge of the ground it is drawn as part of the sky. This is the mean color of src/config/field.ts,
 * and tests/ground-map.test.ts checks that it still is.
 */
export const groundAlbedo: Rgb = [0.203, 0.204, 0.06]; // TUNE

export const sun = {
  /**
   * klx on a surface facing the sun outside the atmosphere: the spectrum of ASTM G-173 weighted with the sensitivity of
   * the eye, both from the tables in Bruneton's code.
   */
  illuminance: 132.5,
  /**
   * The white balance, applied to the light at its source. As with a camera set to daylight, a white surface under the
   * sun and the sky at noon looks white; without it the light there is (1.02, 1, 0.94).
   */
  color: [0.98, 1, 1.06] as Rgb, // TUNE
  /** Radians, Hillaire's code. */
  angularRadius: 0.004675,
  /**
   * How much darker the edge of the disc is than its middle, `1 - x (1 - cos)`: the classical value for a gray
   * atmosphere in the Eddington approximation.
   */
  limbDarkening: 0.6,
  /** kcd/m². The real disc has about 1.9 million, too much for 16-bit numbers and for the edges to be smooth. */
  maxLuminance: 2000, // TUNE
} as const;

/** Sizes of the tables, TUNE. See src/render/sky-model.ts and src/render/sky-nodes.ts. */
export const tables = {
  transmittance: { width: 256, height: 64, steps: 40 }, // TUNE, the paper has the same
  scattering: { width: 32, height: 32, steps: 12, zeniths: 8, azimuths: 6 }, // TUNE, `zeniths` × `azimuths` directions
  view: { width: 128, height: 128, steps: 32 }, // TUNE
  /** One tile for each distance. The distances grow quadratically up to `range`. */
  haze: { width: 32, height: 48, columns: 8, rows: 4, steps: 12, range: 200_000 }, // TUNE, m
  /** Below this relative change of the camera height the tables are not drawn again. */
  heightStep: 0.002, // TUNE
} as const;

/** m, where the share of direct sunlight in the light of the air is computed, see `scatteredOnce` in sky-model.ts. Linear between them. */
export const directLight = { heights: [0, 1500, 6000] } as const;

/**
 * One exposure for the whole picture. It follows the light of a clear day on the ground and, under a cloud, `opening`. It
 * never follows the picture itself, so the base of a storm stays dark. An `adaptation` of 1 would make noon and dusk
 * equally bright, 0 would keep the exposure of noon at dusk.
 */
export const exposure = {
  reference: 100, // TUNE, klx on level ground at which a white surface gets the value `white`
  white: 1.8, // TUNE, before the tone mapping, which still shows differences well above 1
  adaptation: 0.65, // TUNE
  darkest: 0.05, // TUNE, klx, with less light than this the picture gets darker
} as const;

/**
 * Degrees that the sun moves between two frames after which its light counts as another one: the collected picture of the cloud is dropped, its light is
 * computed at once, and the exposure does not adapt. In 60 frames a second the clock passes it at about 700 times its real speed.
 */
export const sunJump = 0.05; // TUNE

/**
 * How much the exposure opens under the cloud, src/render/exposure.ts. It follows the share of the light of a clear day that
 * reaches the surroundings of the camera, and only in part, so it stays darker there than outside.
 */
export const opening = {
  from: 0.5, // TUNE, share of the light below which it opens. With more light the exposure is that of a clear day
  adaptation: 0.5, // TUNE, 1 would make the field under the storm as bright as at the share `from`, 0 would leave it dark
  /**
   * s until 63% of a change is done. Tunnels are lit so that the eyes of a driver can follow, and the curve for that, CIE 88,
   * lets the light fall by this much in 2 to 5 s (known from memory). Toward the light eyes are faster.
   */
  time: { toDark: 5, toLight: 2 }, // TUNE
  jumpTime: 20, // TUNE, s of the storm between two frames after which it does not adapt but begins anew
  jumpDistance: 1000, // TUNE, m, the same for the way of the camera
  /** Where the light is computed: at the camera and in a ring around it. */
  ring: { radius: 1500, places: 6 }, // TUNE, m
  sunSteps: 24, // TUNE, along the way to the sun
  skySteps: 10, // TUNE, along the way in each direction of the sky
} as const;

/**
 * The style of the picture, agreed with the author on 2026-12-25: what is added to the AgX tone mapping, see
 * src/render/tone-mapping.ts. All values are for colors as the screen gets them, 0..1.
 */
export const toneMapping = {
  gain: 1, // TUNE, of the light before AgX
  pivot: 0.52, // TUNE, the brightness that stays
  /** Saturation of strong colors. That of pale ones is in mood.ts. `from`: chroma, a share of the brightness, between which one becomes the other. */
  saturation: { strong: 0.85, from: [0.1, 0.8] }, // TUNE
  /** Brightness where the tint of the shadows becomes that of the lights, both in mood.ts. */
  between: [0.2, 0.75], // TUNE
} as const;
