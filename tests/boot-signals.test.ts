import { describe, expect, it } from 'bun:test';
import { boot as config } from '../src/config/boot';
import { BootSignals } from '../src/game/boot-signals';
import type { BootState } from '../src/game/boot-signals';

const inTime = config.longest - 1;

/** Draws frames this many ms apart and returns the time of the last one. */
function draw(signals: BootSignals, count: number, from = 0, apart: number = inTime): number {
  for (let i = 0; i < count; i++) signals.frameDrawn(from + i * apart);
  return from + (count - 1) * apart;
}

describe('BootSignals', () => {
  it('tells every step once, in the order in which it happens', () => {
    const signals = new BootSignals();
    const seen: BootState[] = [];
    signals.listen((state) => void seen.push(state));
    signals.sceneMade();
    signals.sceneMade();
    signals.shadersBuilt(1, 14);
    signals.stormCalculated();
    signals.stormCalculated();
    signals.shadersBuilt(2, 35);
    draw(signals, config.frames + 5);
    expect(seen.map(({ hasScene, hasStorm, shaders, hasPicture, isRunning }) =>
      [hasScene, hasStorm, shaders.built, shaders.all, hasPicture, isRunning].map(Number).join(' '))).toEqual([
      '0 0 0 0 0 0', '1 0 0 0 0 0', '1 0 1 14 0 0', '1 1 1 14 0 0', '1 1 2 35 0 0', '1 1 2 35 1 0', '1 1 2 35 1 1',
    ]);
  });

  it('runs only after enough frames in a row came in time', () => {
    const signals = new BootSignals();
    signals.stormCalculated();
    const last = draw(signals, config.frames); // the first one has none before it
    expect(signals.state.isRunning).toBe(false);
    const late = last + config.longest + 1;
    draw(signals, config.frames, late);
    expect(signals.state.isRunning).toBe(false);
    signals.frameDrawn(late + config.frames * inTime);
    expect(signals.state.isRunning).toBe(true);
  });

  it('does not run without a storm', () => {
    const signals = new BootSignals();
    const last = draw(signals, 3 * config.frames);
    expect(signals.state).toMatchObject({ hasPicture: true, isRunning: false });
    signals.stormCalculated();
    signals.frameDrawn(last + inTime);
    expect(signals.state.isRunning).toBe(true);
  });

  it('fulfills its promise when the picture runs', async () => {
    const signals = new BootSignals();
    let isDone = false;
    void signals.running.then(() => { isDone = true; });
    signals.stormCalculated();
    draw(signals, config.frames);
    await Promise.resolve();
    expect(isDone).toBe(false);
    signals.frameDrawn(config.frames * inTime);
    await signals.running;
    expect(isDone).toBe(true);
  });

  it('does not call a listener that has ended', () => {
    const signals = new BootSignals();
    let calls = 0;
    const end = signals.listen(() => { calls++; });
    end();
    signals.sceneMade();
    expect(calls).toBe(1);
  });
});
