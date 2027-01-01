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
        "src/renderer/src/components/ui/**",
        "src/renderer/src/main.tsx",
        "src/studio/main.tsx",
        // Web demo start-up and recording: run in a browser with the app.
        "src/demo/{main,record}.ts",
        "src/demo/scenes.tsx",
        // Browser demo of the model: start-up, and the worker around count.ts.
        "src/space/{main.tsx,worker.ts}",
      ],
      // A ratchet against regression, set just below what was measured over
      // all source files (see the CHANGELOG entry that set them): raise them
      // when coverage rises, never lower them to make a change pass.
      thresholds: {
        lines: 75.5,
        functions: 66.5,
        statements: 73.5,
        branches: 66,
      },
    },
  },
});
