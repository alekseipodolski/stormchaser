import { describe, expect, it } from 'bun:test';
import { playback as config } from '../src/config/playback';
import { dayOf } from '../src/game/run';
import { StormClient } from '../src/game/storm-client';
import { Playback } from '../src/storm/playback';
import type { StormAnswer, StormRequest } from '../src/storm/playback';

/** The thread of the storm without a thread: it answers at once, or as told. */
class Thread extends EventTarget {
  static mode: 'answers' | 'fails' | 'silent' = 'answers';
  readonly #playback = new Playback((data: StormAnswer) => this.dispatchEvent(new MessageEvent('message', { data })));

  postMessage(request: StormRequest): void {
    if (Thread.mode === 'fails') this.dispatchEvent(new ErrorEvent('error', { message: 'The sounding ends too low.' }));
    if (Thread.mode !== 'answers') return;
    this.#playback.ask(request);
    this.#playback.run(() => false);
  }
}

function open() {
  const errors: string[] = [];
  const { Worker } = globalThis;
  Thread.mode = 'answers';
  globalThis.Worker = Thread as unknown as typeof Worker;
  const client = new StormClient((message) => errors.push(message));
  globalThis.Worker = Worker;
  client.start({ seed: 1, day: dayOf(1) }, 100);
  return { client, errors };
}

describe('the storm for the page', () => {
  it('says to which jump the moment belongs', () => {
    const { client } = open();
    expect([client.jump, client.shownJump, client.seeking]).toEqual([1, 1, false]);
    Thread.mode = 'silent';
    client.seek(200);
    expect([client.jump, client.shownJump, client.seeking]).toEqual([2, 1, true]);
    expect(client.update(0.1)?.state.time).toBeCloseTo(100, 6); // the old one stays
  });

  it('says that it has failed, and tries again with the next jump', () => {
    const { client, errors } = open();
    Thread.mode = 'fails';
    client.seek(200);
    expect(client.failed).toBe(true);
    expect(errors).toEqual(['The sounding ends too low.']);
    expect(client.update(0.1)?.state.time).toBeCloseTo(100, 6);
    Thread.mode = 'answers';
    client.seek(300);
    expect([client.failed, client.seeking]).toEqual([false, false]);
    expect(client.update(0)?.state.time).toBeCloseTo(300, 6);
  });

  it('does not wait for ever for a thread that says nothing', () => {
    const { client, errors } = open();
    client.update(1000); // nothing is being calculated
    Thread.mode = 'silent';
    client.seek(200);
    for (let second = 0; second < config.patience; second++) client.update(1);
    expect(client.failed).toBe(false);
    client.update(1);
    client.update(1);
    expect(client.failed).toBe(true);
    expect(errors).toHaveLength(1);
  });
});
