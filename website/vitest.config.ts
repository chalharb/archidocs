import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["test/**/*.test.ts"],
    globalSetup: ["test/global-setup.ts"],
    setupFiles: ["test/temp-cleanup.ts"],
    testTimeout: 120_000,
    hookTimeout: 120_000,
    // Astro keeps build state in website/.astro, so two builds at once would clash.
    fileParallelism: false,
  },
});
