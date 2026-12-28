import { describe, expect, it } from 'bun:test';
import { flightStorm } from '../src/config/benchmark';
import { recordFlightStorm } from '../src/debug/benchmark-storm';

const stormAt = recordFlightStorm(30);
const shares = [0, 0.123, 0.5, 0.99, 1];

describe('the storm of the benchmark', () => {
  it('is the same in every run', () => {
    const again = recordFlightStorm(30);
    for (const share of shares) expect(again(share)).toEqual(stormAt(share));
  });

  it('begins with a tornado at the chosen place and moves on evenly', () => {
    const { moment, origin } = stormAt(0);
    const { tornado } = moment.state;
    expect(tornado?.pos[0]).toBeCloseTo(origin[0] + flightStorm.tornado[0], 6);
    expect(tornado?.pos[1]).toBeCloseTo(origin[1] + flightStorm.tornado[1], 6);
    for (const share of shares) {
      expect(stormAt(share).moment.state.time).toBeCloseTo(flightStorm.start + share * 30, 6);
      expect(stormAt(share).moment.state.tornado).not.toBeNull();
      expect(stormAt(share).origin).toEqual(origin);
    }
  });
});
