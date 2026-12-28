import { build, defineConfig } from 'vite';
import type { Plugin } from 'vite';
import { describeCommit } from './tools/git.mjs';

/** Writes a small script with everything it imports into index.html, so that it runs before the code of the game has been loaded. */
function earlyScript(entry: string): Plugin {
  return {
    name: 'early-script',
    async transformIndexHtml() {
      const built = await build({
        configFile: false, logLevel: 'error', build: { write: false, lib: { entry, formats: ['iife'], name: 'early' } },
      });
      const [result] = Array.isArray(built) ? built : [built];
      if (!result || !('output' in result)) throw new Error(`${entry} was not built.`);
      return [{ tag: 'script', children: result.output[0].code, injectTo: 'body' }];
    },
  };
}

export default defineConfig(({ command }) => ({
  // Relative, so that one build works at the site root and under /stormchaser/ on GitHub Pages.
  base: './',
  // Goes into the benchmark report, see src/debug/build.ts.
  define: { BUILD_INFO: JSON.stringify({ ...describeCommit(), devServer: command === 'serve' }) },
  plugins: [earlyScript('src/game/loading/early.ts')],
}));
