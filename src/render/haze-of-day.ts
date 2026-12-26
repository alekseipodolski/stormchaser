import { interpolate } from '../atmosphere/numeric';
import { hazeDays, hazeMoisture } from '../config/sky';
import type { HazeOfDay } from '../config/sky';

const days = [hazeDays.clear, hazeDays.usual, hazeDays.thick] as const;
const moistures = Float64Array.of(hazeMoisture.clear, hazeMoisture.usual, hazeMoisture.thick);

/** The haze of a day with this moisture at the ground, kg/kg. The density changes by equal shares, because that is what the eye sees. */
export function hazeOfDay(qv0: number): HazeOfDay {
  const inside = Math.min(Math.max(qv0, hazeMoisture.clear), hazeMoisture.thick);
  const mean = (value: (day: HazeOfDay) => number) => interpolate(inside, moistures, Float64Array.from(days, value));
  return {
    scattering: Math.exp(mean((day) => Math.log(day.scattering))),
    absorption: Math.exp(mean((day) => Math.log(day.absorption))),
    scaleHeight: mean((day) => day.scaleHeight),
    asymmetry: mean((day) => day.asymmetry),
  };
}
