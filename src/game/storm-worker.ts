import { playback as config } from '../config/playback';
import { Playback } from '../storm/playback';
import type { StormRequest } from '../storm/playback';

// The thread of the storm. src/game/storm-client.ts starts it.

const playback = new Playback((answer, transfer) => self.postMessage(answer, { transfer: transfer as ArrayBuffer[] }));
let working = false;

self.addEventListener('message', ({ data }: MessageEvent<StormRequest>) => {
  playback.ask(data);
  if (!working) work();
});

/** Calculates in slices. A new request arrives between them, so a jump does not wait for the end of the one before it. */
function work(): void {
  const start = performance.now();
  working = false; // also after an error, so that another run can begin
  if (playback.run(() => performance.now() - start > config.slice)) return;
  working = true;
  setTimeout(work);
}
