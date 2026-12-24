import { defineConfig } from 'vitest/config';
import { describeCommit } from './tools/git.mjs';

export default defineConfig(({ command }) => ({
  // Relative, so that one build works at the site root and under /stormchaser/ on GitHub Pages.
  base: './',
  // Goes into the benchmark report, see src/debug/build.ts.
  define: { BUILD_INFO: JSON.stringify({ ...describeCommit(), devServer: command === 'serve' }) },
  test: {
    include: ['tests/**/*.test.ts'],
    // Some tests play thousands of storms. The machines of GitHub need several times longer for that than a Mac.
    testTimeout: 30_000,
  },
}));
