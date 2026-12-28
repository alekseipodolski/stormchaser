import { generateSounding } from '../../src/atmosphere/hodograph';
import { dayIndices } from '../../src/atmosphere/indices';
import { dayOf } from '../../src/game/run';

/** The indices of the usual day of a seed. */
export const indicesOf = (seed: number) => dayIndices(generateSounding(dayOf(seed)));
