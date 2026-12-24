import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Relative, so that one build works at the site root and under /stormchaser/ on GitHub Pages.
  base: './',
  test: {
    include: ['tests/**/*.test.ts'],
  },
});
