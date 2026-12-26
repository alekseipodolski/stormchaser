import { defineConfig } from '@playwright/test';

const port = 4175;

export default defineConfig({
  testDir: 'tests/browser',
  // Also divides the tests of one file, so that the machines of the CI get equal parts.
  fullyParallel: true,
  // One set of screenshots for every system: the flags below make Chromium draw with SwiftShader, a software
  // renderer bundled with it, so macOS and Linux give nearly the same pixels. The tolerance covers the rest.
  snapshotPathTemplate: '{testDir}/{arg}{ext}',
  // SwiftShader needs 0.2 to 0.4 s for a frame with grass on a free Mac, and more next to other tests or on the CI machine.
  timeout: 180_000,
  expect: { timeout: 60_000, toHaveScreenshot: { threshold: 0.1, maxDiffPixelRatio: 0.005 } },
  use: {
    baseURL: `http://localhost:${port}`,
    viewport: { width: 960, height: 540 },
    launchOptions: {
      args: [
        '--use-angle=swiftshader',
        '--enable-unsafe-webgpu',
        '--use-webgpu-adapter=swiftshader',
        // On Linux the WebGPU canvas stays blank without these two.
        '--use-vulkan=swiftshader',
        '--enable-features=Vulkan',
      ],
    },
  },
  webServer: {
    // Without --bypass-lock the tests would not start while another preview of the project is open.
    command: `bun --bun vite preview --port ${port} --strictPort --bypass-lock`,
    port,
    reuseExistingServer: false,
  },
});
