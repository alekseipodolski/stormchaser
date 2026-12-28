import type { BootSignals } from '../game/boot-signals';

/** `?boot` writes every step of the loading into the console, with the ms since the page was opened. */
export function logBoot(signals: BootSignals, search: string): void {
  if (!new URLSearchParams(search).has('boot')) return;
  signals.listen(({ hasScene, hasStorm, shaders: { built, all }, hasPicture, isRunning }) => {
    const done = [hasScene && 'scene', hasStorm && 'storm', `shaders ${built} of ${all}`, hasPicture && 'picture', isRunning && 'running'];
    console.info(`boot ${performance.now().toFixed(0)} ms: ${done.filter(Boolean).join(', ')}`);
  });
}
