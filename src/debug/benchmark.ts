import { benchmark as config } from '../config/benchmark';
import { isWebGLForced, NoBackendError } from '../render/renderer';
import type { Distribution } from '../render/timing-summary';
import { buildReport, formatReport, planBenchmark, reportFileName } from './benchmark-report';
import type { BenchmarkPlan, BenchmarkReport } from './benchmark-report';
import { runBenchmark, SpoiledRunError } from './benchmark-run';
import { build } from './build';
import { element } from '../game/element';
import { describeBackend, describeStep, milliseconds } from './timings';

const { width, height } = config.size;

/** Shows the benchmark in the container instead of the scene. The scene is created only after a click on Start. */
export function openBenchmark(container: HTMLElement, search: string): void {
  const plan = planBenchmark(search);
  const webGLForced = isWebGLForced(search);
  const root = element('main', { className: 'benchmark' });
  container.replaceChildren(root);

  const run = async () => {
    const progress = element('p', { className: 'benchmark-progress', role: 'status' });
    // Of its own, because the view of a run stopped early may add its canvas after the failure is shown.
    const stage = element('div', { className: 'benchmark-stage' }, progress);
    root.replaceChildren(stage);
    try {
      const result = await runBenchmark(stage, {
        plan,
        webGLForced,
        onProgress: (text) => { progress.textContent = text; },
      });
      const { userAgent } = navigator;
      const report = buildReport(result, { build, date: new Date(), userAgent, pixelRatio: devicePixelRatio });
      root.replaceChildren(resultPage(report));
    } catch (error) {
      if (!(error instanceof SpoiledRunError || error instanceof NoBackendError)) {
        root.replaceChildren(failurePage('The benchmark failed. The browser console has the details.'));
        throw error;
      }
      root.replaceChildren(failurePage(error.message));
    }
  };
  root.append(startPage(plan, webGLForced, () => void run()));
}

/** The address of this page with the other renderer. */
function otherRendererLink(webGLForced: boolean): HTMLElement {
  const url = new URL(location.href);
  if (webGLForced) url.searchParams.delete('renderer');
  else url.searchParams.set('renderer', 'webgl');
  return element('a', { href: url.href }, webGLForced ? 'Use WebGPU' : 'Use WebGL 2');
}

const sceneLink = () => element('a', { href: './' }, 'Back to the scene');

function startPage(plan: BenchmarkPlan, webGLForced: boolean, onStart: () => void): HTMLElement {
  const start = element('button', { type: 'button', className: 'primary' }, 'Start');
  start.addEventListener('click', onStart, { once: true });
  const shortened = plan.duration < config.duration;
  return element('div', { className: 'benchmark-page' },
    element('h1', {}, 'Benchmark'),
    element('p', {}, `The camera flies a fixed path for ${plan.duration} s, and the page measures how long each frame `
      + 'takes. At the end you get a file with the results. Nothing is sent anywhere.'),
    ...(shortened ? [shortenedWarning(plan.duration)] : []),
    ...(plan.cloud ? [] : [noCloudWarning()]),
    element('ul', {},
      element('li', {}, 'Keep this tab visible until the end.'),
      element('li', {}, 'Do not resize or zoom the window, and do not move it to another screen.'),
      element('li', {}, 'On a laptop, plug in the charger and turn off battery saving.'),
      element('li', {}, 'Close heavy programs and other tabs with video or 3D.')),
    element('p', {}, webGLForced ? 'Renderer: WebGL 2. ' : 'Renderer: WebGPU, or WebGL 2 if WebGPU does not start. ',
      otherRendererLink(webGLForced)),
    element('p', { className: 'actions' }, start, sceneLink()),
    element('p', { className: 'note' }, `The scene is always drawn at ${width}×${height} pixels and scaled to the window.`));
}

const shortenedWarning = (duration: number) => element('p', { className: 'warning' },
  `This is a shortened run: ${duration} s instead of ${config.duration} s. Do not compare it with full runs.`);

const noCloudWarning = () => element('p', { className: 'warning' },
  'This is a run without the cloud, the most expensive part of the scene. Do not compare it with full runs.');

function failurePage(reason: string): HTMLElement {
  const again = element('button', { type: 'button', className: 'primary' }, 'Try again');
  // A reload also gives a fresh graphics device.
  again.addEventListener('click', () => location.reload());
  return element('div', { className: 'benchmark-page' },
    element('h1', {}, 'No results'),
    element('p', { className: 'warning', role: 'alert' }, reason),
    element('p', {}, 'The run was stopped, and there is no report, because its numbers would be misleading.'),
    element('p', { className: 'actions' }, again, sceneLink()));
}

function resultPage(report: BenchmarkReport): HTMLElement {
  const { build: { commit, dirty, devServer }, display, drawingBuffer, gpuTimer, passes } = report;
  const text = formatReport(report);
  const facts = {
    'Renderer': describeBackend(report),
    'Adapter': Object.values(report.adapter).filter((value) => typeof value === 'string' && value !== '').join(', ')
      || 'hidden by the browser',
    'Resolution': `${drawingBuffer.width}×${drawingBuffer.height} pixels`,
    'Display': display.refreshInterval === null ? 'refresh rate unknown'
      : `about ${display.refreshRateHz} Hz, one refresh takes ${milliseconds(display.refreshInterval)}`,
    'GPU timer': gpuTimer ? `${gpuTimer.method}, ${describeStep(gpuTimer.observedStep ?? Infinity)}`
      : 'unavailable in this browser',
    'Frames': `${report.frameCount} in ${report.durationSeconds} s`
      + (report.framesWithoutTimings > 0 ? `, ${report.framesWithoutTimings} of them without times` : ''),
    'Lost GPU times': gpuTimer ? passes.map(({ name, lostGpuSamples }) => `${name}: ${lostGpuSamples}`).join(', ') : 'no timer',
    'Build': commit ? `${commit.slice(0, 7)}${dirty ? ' with uncommitted changes' : ''}`
      + `${devServer ? ', development server' : ''}` : 'unknown',
  };
  const rows: [string, Distribution | null][] = [
    ['Frame interval', report.frameInterval],
    ['CPU, whole frame', report.cpuPerFrame],
    ...passes.flatMap(({ name, budget, cpu, gpu }): [string, Distribution | null][] => [
      [`CPU, ${name} pass`, cpu],
      [`GPU, ${name} pass${budget === null ? '' : `, budget ${budget} ms`}`, gpu],
    ]),
  ];

  const status = element('span', { role: 'status' });
  const copy = element('button', { type: 'button' }, 'Copy JSON');
  copy.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(text);
      status.textContent = 'Copied';
    } catch {
      status.textContent = 'The browser did not allow copying. Download the file instead.';
    }
  });
  const download = element('a', {
    className: 'button primary',
    href: URL.createObjectURL(new Blob([text], { type: 'application/json' })),
    download: reportFileName(report),
  }, 'Download JSON');

  return element('div', { className: 'benchmark-page' },
    element('h1', {}, 'Results'),
    ...(report.shortened ? [shortenedWarning(report.durationSeconds)] : []),
    ...(report.cloud ? [] : [noCloudWarning()]),
    element('p', { className: 'actions' }, download, copy, status),
    element('table', {},
      element('thead', {}, element('tr', {},
        ...['', 'Mean', 'Median', '95%', '99%', 'Longest'].map((title) => element('th', { scope: 'col' }, title)))),
      element('tbody', {}, ...rows.map(([name, times]) => element('tr', {},
        element('th', { scope: 'row' }, name),
        ...(['mean', 'median', 'p95', 'p99', 'max'] as const).map((key) =>
          element('td', {}, milliseconds(times && times[key]))))))),
    element('p', { className: 'note' }, 'The 95% and 99% columns: that share of the frames took no longer than this.'),
    element('p', {}, 'The browser waits for the display, so the frame interval is never much shorter than one refresh. '
      + 'An interval of one refresh says only that the frame fitted into it, not how much time the scene needs. '
      + 'For that, look at the times of the passes.'),
    element('dl', {}, ...Object.entries(facts).flatMap(([name, value]) =>
      [element('dt', {}, name), element('dd', {}, value)])),
    element('p', { className: 'actions' }, element('a', { href: location.href }, 'Run again'), sceneLink()));
}
