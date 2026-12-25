import { defineConfig } from 'vitest/config';
import { describeCommit } from './tools/git.mjs';

/**
 * Unit tests that `bun run critical` leaves out: they play many storms or sum over whole clouds and take most of the time. Run them when
 * their part changes; `bun run check` runs everything. See docs/SPEC.md, "Which tests to run".
 */
const slow = ['benchmark-storm', 'cirrus', 'cloud', 'cumulus', 'exposure', 'lightning', 'phases', 'playback', 'precipitation', 'rope', 'waves'];

export default defineConfig(({ command, mode }) => ({
  // Relative, so that one build works at the site root and under /stormchaser/ on GitHub Pages.
  base: './',
  // Goes into the benchmark report, see src/debug/build.ts.
  define: { BUILD_INFO: JSON.stringify({ ...describeCommit(), devServer: command === 'serve' }) },
  test: {
    include: ['tests/**/*.test.ts'],
    exclude: mode === 'critical' ? slow.map((name) => `tests/${name}.test.ts`) : [],
    // Some tests play thousands of storms. The machines of GitHub need several times longer for that than a Mac.
    testTimeout: 30_000,
  },
}));
