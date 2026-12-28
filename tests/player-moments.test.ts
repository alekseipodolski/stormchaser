import { describe, expect, it } from 'bun:test';
import { hodographs } from '../src/config/day';
import { moments } from '../src/config/moments';
import { eyeLevel } from '../src/config/view';
import { parseCamera } from '../src/debug/camera-pose';
import { parseStorm } from '../src/debug/storm-fields';
import { parseTime } from '../src/game/clock';
import { linkTo, viewedRun, viewerLink } from '../src/game/player/link';
import { goAlong, isStillThere, poseOf } from '../src/game/player/marked';
import { createRun, dayOf } from '../src/game/run';
import { PerspectiveCamera } from 'three/webgpu';
import { placeCamera, poseOfCamera } from '../src/render/coordinates';

const degree = Math.PI / 180;

describe('the card that is marked', () => {
  it('stays while the storm plays on for a while', () => {
    for (const moment of moments) {
      const pose = poseOf(moment);
      expect(isStillThere(moment, { storm: moment.storm, pose })).toBe(true);
      expect(isStillThere(moment, { storm: moment.storm + 119, pose })).toBe(true);
      expect(isStillThere(moment, { storm: moment.storm + 121, pose })).toBe(false);
      expect(isStillThere(moment, { storm: moment.storm - 10, pose })).toBe(false);
    }
  });

  it('goes when somebody flies away or turns around, but not for a glance aside', () => {
    for (const moment of moments) {
      const pose = poseOf(moment);
      const [east, north, up] = pose.position;
      const after = (change: Partial<typeof pose>) => isStillThere(moment, { storm: moment.storm, pose: { ...pose, ...change } });
      expect(after({ position: [east + 3, north, up] })).toBe(true);
      expect(after({ position: [east, north - 10, up] })).toBe(false);
      expect(after({ position: [east, north, up + 10] })).toBe(false);
      expect(after({ heading: pose.heading + 10 * degree })).toBe(true);
      expect(after({ heading: pose.heading + 2 * Math.PI })).toBe(true); // the same direction
      expect(after({ heading: pose.heading - 20 * degree })).toBe(false);
      expect(after({ pitch: pose.pitch - 20 * degree })).toBe(false);
    }
  });

  it('compares with what the camera really has', () => {
    const camera = new PerspectiveCamera();
    for (const moment of moments) {
      placeCamera(camera, poseOf(moment));
      expect(isStillThere(moment, { storm: moment.storm, pose: poseOfCamera(camera) })).toBe(true);
    }
  });
});

describe('a camera that goes along with the storm', () => {
  it('keeps its place beside it, its height and its view, and comes back exactly', () => {
    const pose = { position: [16_609, 6244, 1.7], heading: 5.1, pitch: 0.17 } as const;
    const there = goAlong(pose, [13_781, 7_834], [34_290, 16_668]);
    expect(there).toEqual({ position: [16_609 + 20_509, 6244 + 8834, 1.7], heading: 5.1, pitch: 0.17 });
    expect(goAlong(there, [34_290, 16_668], [13_781, 7_834])).toEqual(pose);
  });
});

describe('the cards', () => {
  it('are the six of the author, at eye level', () => {
    expect(moments.map(({ name }) => name)).toEqual([
      'Tornado by day', 'Tornado in gold', 'Last light', 'The whole storm', 'Under the anvil', 'Storm at sunset',
    ]);
    for (const { position } of moments) expect(position[2]).toBe(eyeLevel);
  });

  it('keep the horizon above the open cards, also on a phone', () => {
    // Shares of the height from the bottom: 120 of 1000 px on a computer, 230 of 844 px on a phone with a home indicator.
    for (const { pitch } of moments) expect(0.5 - Math.tan(pitch * degree) / Math.tan(30 * degree) / 2).toBeGreaterThan(230 / 844);
  });
});

describe('a link to the view', () => {
  const shown = { run: { seed: 42, day: dayOf(42) }, storm: 1600.7, isPlaying: false, minute: 20 * 60 + 45, pose: poseOf({ ...moments[0], position: [1, -2, 1.7], heading: 293, pitch: 10 } as typeof moments[number]) };

  it('brings back everything that has a place in the address', () => {
    const link = linkTo('https://example.org/a/?look=clean&seed=1&time=12:00&flyover=1&pause&camera=1,2,3,4,5#x', shown);
    expect(link).toBe('https://example.org/a/?look=clean&seed=42&storm=1600&time=20:45&camera=1,-2,1.7,293,10&pause');
    const { search } = new URL(link);
    expect(createRun(search)).toEqual(shown.run);
    expect(parseStorm(search)).toEqual({ time: 1600, playing: false });
    expect(parseTime(search).hour).toBe(20.75);
    expect(parseCamera(search)?.position).toEqual([1, -2, 1.7]);
  });

  it('says what was changed by hand', () => {
    const run = { seed: 1, day: { ...dayOf(1), wrapped: true, overcast: true } };
    const { search } = new URL(linkTo('https://example.org/', { ...shown, run, isPlaying: true }));
    expect(search).toContain('rain=wrapped&sky=overcast');
    expect(search).not.toContain('pause');
    expect(createRun(search)).toEqual(run);
  });
});

describe('the address of the storm viewer', () => {
  it('has only the seed on the day of the seed', () => {
    for (const seed of [1, 2, 7, 42]) {
      const run = { seed, day: dayOf(seed) };
      expect(viewerLink(run)).toBe(`?viewer&seed=${seed}`);
      expect(viewedRun(viewerLink(run))).toEqual(run);
    }
  });

  it('brings along what was changed by hand', () => {
    const run = { seed: 1, day: { ...dayOf(1), wrapped: true, qv0: 0.0165, hodograph: { ...hodographs.moderate, u0: -2.5 } } };
    expect(viewerLink(run)).toBe('?viewer&seed=1&rain=wrapped&moisture=16.5&wind=-2.5,6,8,14');
    expect(viewedRun(viewerLink(run))).toEqual(run);
  });

  it('keeps the usual day when a value is wrong', () => {
    for (const wrong of ['moisture=', 'moisture=wet', 'moisture=40', 'wind=', 'wind=1,2,3', 'wind=1,2,,4', 'wind=1,2,3,400', 'wind=1,2,3,4,5']) {
      expect(viewedRun(`?viewer&seed=1&${wrong}`)).toEqual({ seed: 1, day: dayOf(1) });
    }
  });
});
