import { describe, it, expectTypeOf } from "vitest";
import { z } from "zod";
import { loadRuntimeConfig } from "../src/index.js";
import { createRuntimeConfig } from "../src/react.js";

describe("type inference", () => {
  it("infers the config type from a zod schema via Standard Schema", async () => {
    const schema = z.object({
      API_URL: z.string().url(),
      ENVIRONMENT: z.enum(["dev", "test", "prod"]),
      RETRIES: z.number(),
    });

    const config = await loadRuntimeConfig({ schema });
    expectTypeOf(config).toEqualTypeOf<{
      API_URL: string;
      ENVIRONMENT: "dev" | "test" | "prod";
      RETRIES: number;
    }>();
  });

  it("infers the config type from a validate function", async () => {
    const config = await loadRuntimeConfig({
      validate: (): { FLAG: boolean } => ({ FLAG: true }),
    });
    expectTypeOf(config).toEqualTypeOf<{ FLAG: boolean }>();
  });

  it("falls back to the explicit generic when nothing is given", async () => {
    const config = await loadRuntimeConfig<{ X: number }>();
    expectTypeOf(config).toEqualTypeOf<{ X: number }>();
  });

  it("types useConfig from createRuntimeConfig without a generic at call site", () => {
    interface AppConfig {
      API_URL: string;
    }
    const { useConfig } = createRuntimeConfig<AppConfig>();
    expectTypeOf(useConfig).returns.toEqualTypeOf<AppConfig>();
  });
});
