import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // vitest 4 removed `environmentMatchGlobs`, so we split by projects: the
    // core suite runs in `node` (the core must work without a DOM), while the
    // React provider/hook tests need a DOM and run in `happy-dom`.
    projects: [
      {
        test: {
          name: "node",
          environment: "node",
          include: ["test/*.test.ts"],
          typecheck: {
            // Run the type-level tests (expectTypeOf) as part of `vitest run`.
            enabled: true,
            include: ["test/**/*.test-d.ts"],
          },
        },
      },
      {
        test: {
          name: "dom",
          environment: "happy-dom",
          include: ["test/react/**/*.test.tsx"],
        },
      },
    ],
  },
});
