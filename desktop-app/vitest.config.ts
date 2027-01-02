import { resolve } from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@shared": resolve(__dirname, "src/shared"),
      "@renderer": resolve(__dirname, "src/renderer/src"),
      "@studio": resolve(__dirname, "src/studio"),
      "@datasets": resolve(__dirname, "../datasets/data"),
    },
  },
  test: {
    include: ["src/**/*.{test,spec}.{ts,tsx}"],
    environment: "node",
    // The HTTP service's host check is on by default (fail closed); tests
    // use made-up hosts and switch it off here.
    setupFiles: ["src/main/services/core/egress.test-setup.ts"],
    coverage: {
      provider: "v8",
      reporter: ["text", "html", "lcov", "json-summary"],
      reportsDirectory: "coverage",
      // Every source file counts, also those no test loads: without this the
      // figure only described the files that already had tests.
      include: ["src/**/*.{ts,tsx}"],
      exclude: [
        "src/**/*.d.ts",
        "src/**/*.{test,spec}.{ts,tsx}",
        // Helpers of the tests, not part of the app.
        "src/{renderer/src,studio}/test/**",
        "src/**/*.{test-setup,fixture}.ts",
        "src/**/__fixtures__/**",
        "src/renderer/src/components/ui/**",
        "src/renderer/src/main.tsx",
        "src/studio/main.tsx",
        // Web demo start-up and recording: run in a browser with the app.
        "src/demo/{main,record}.ts",
        "src/demo/scenes.tsx",
        // Browser demo of the model: start-up, and the worker around count.ts.
        "src/space/{main.tsx,worker.ts}",
      ],
      // What CI asks of every change, over all source files: 80 %, set by the
      // owner below what is measured. Never lower it to make a change pass.
      thresholds: {
        lines: 80,
        functions: 80,
        statements: 80,
        branches: 80,
      },
    },
  },
});
