import { playback } from '../config/playback';
import { viewer } from '../config/viewer';
import type { StormClient } from '../game/storm-client';
import { element } from '../game/element';

const longest = viewer.longestRun * 3600; // s

/** `?storm=1200&pause`: the second of the storm at which the page begins, and whether it stands still there. */
export function parseStorm(search: string): { time: number; playing: boolean } {
  const parameters = new URLSearchParams(search);
  const text = parameters.get('storm');
  const time = text ? Number(text) : NaN;
  return { time: time >= 0 && time <= longest ? time : playback.start, playing: !parameters.has('pause') };
}

const pad = (value: number) => String(value).padStart(2, '0');

function formatTime(seconds: number): string {
  const whole = Math.floor(seconds);
  return `${Math.floor(whole / 3600)}:${pad(Math.floor(whole / 60) % 60)}:${pad(whole % 60)}`;
}

/** The part of the debug panel that plays the storm, stops it and jumps. Call `update` with every frame. */
export function stormFields(storm: StormClient): { elements: HTMLElement[]; update: () => void } {
  const button = element('button', { type: 'button' });
  const output = element('output');
  const input = element('input', { type: 'range', min: '0', max: String(longest), step: '10' });
  let shown = '';
  const update = () => {
    const { time, playing, seeking } = storm;
    const text = `${formatTime(time)}${seeking ? ', calculating' : ''}`;
    if (`${text} ${playing}` === shown) return;
    shown = `${text} ${playing}`;
    output.textContent = text;
    input.value = String(time);
    button.textContent = playing ? 'Pause' : 'Play';
  };
  button.addEventListener('click', () => {
    storm.playing = !storm.playing;
    update();
  });
  input.addEventListener('input', () => {
    storm.seek(input.valueAsNumber);
    update();
  });
  update();
  return { elements: [element('h2', {}, 'Storm'), button, element('label', {}, 'Storm time', input, output)], update };
}
