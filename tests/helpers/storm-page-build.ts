import type { Page } from '@playwright/test';
import { build } from 'vite';

const folder = 'storm-page';

/** Builds storm-page.ts as Vite builds the game, with the worker in its own file, and gives the files by name. */
export async function buildStormPage(): Promise<Map<string, string>> {
  const result = await build({
    configFile: false,
    logLevel: 'warn',
    base: './',
    build: {
      write: false,
      rolldownOptions: { input: 'tests/helpers/storm-page.ts', output: { entryFileNames: 'page.js' } },
    },
  });
  const output = [result].flat().flatMap((bundle) => ('output' in bundle ? bundle.output : []));
  return new Map(output.map((file) => {
    const content = file.type === 'chunk' ? file.code : file.source;
    return [file.fileName, typeof content === 'string' ? content : new TextDecoder().decode(content)];
  }));
}

/** Opens an empty page with the script, without writing its files anywhere. */
export async function openStormPage(page: Page, files: ReadonlyMap<string, string>): Promise<void> {
  await page.context().route(`**/${folder}/**`, (route) => {
    const name = new URL(route.request().url()).pathname.split(`/${folder}/`)[1] ?? '';
    if (name === '') {
      return route.fulfill({ contentType: 'text/html', body: '<!doctype html><script type="module" src="page.js"></script>' });
    }
    const body = files.get(name);
    return body === undefined ? route.fulfill({ status: 404 }) : route.fulfill({ contentType: 'text/javascript', body });
  });
  await page.goto(`./${folder}/`);
  await page.waitForFunction(() => 'stormPage' in window);
}
