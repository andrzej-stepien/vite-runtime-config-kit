import { defineConfig } from "tsup";

export default defineConfig({
  // `.` is the framework-agnostic core; `./react` is the optional React entry.
  entry: ["src/index.ts", "src/react.tsx"],
  format: ["esm", "cjs"],
  dts: true,
  clean: true,
  sourcemap: true,
  treeshake: true,
  minify: false,
  splitting: true,
  outExtension({ format }) {
    return { js: format === "cjs" ? ".cjs" : ".js" };
  },
  // React is a peer of the `/react` entry only and must never be bundled.
  external: ["react"],
});
