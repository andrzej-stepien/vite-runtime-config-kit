import { describe, it, expect, afterEach } from "vitest";
import { render, renderHook, screen, cleanup } from "@testing-library/react";
import {
  RuntimeConfigProvider,
  useRuntimeConfig,
  createRuntimeConfig,
} from "../../src/react.js";

afterEach(cleanup);

interface AppConfig {
  API_URL: string;
  ENVIRONMENT: "dev" | "test" | "prod";
}

const config: AppConfig = {
  API_URL: "https://api.example.com",
  ENVIRONMENT: "prod",
};

describe("RuntimeConfigProvider + useRuntimeConfig", () => {
  it("provides the config to consumers", () => {
    function Show() {
      const c = useRuntimeConfig<AppConfig>();
      return <span>{c.API_URL}</span>;
    }
    render(
      <RuntimeConfigProvider config={config}>
        <Show />
      </RuntimeConfigProvider>,
    );
    expect(screen.getByText("https://api.example.com")).toBeTruthy();
  });

  it("throws a readable error when used outside a provider", () => {
    expect(() => renderHook(() => useRuntimeConfig())).toThrowError(
      /must be used inside a <RuntimeConfigProvider>/,
    );
  });
});

describe("createRuntimeConfig", () => {
  it("returns a typed Provider/useConfig pair", () => {
    const { Provider, useConfig } = createRuntimeConfig<AppConfig>();

    const { result } = renderHook(() => useConfig(), {
      wrapper: ({ children }) => (
        <Provider config={config}>{children}</Provider>
      ),
    });
    expect(result.current.ENVIRONMENT).toBe("prod");
  });

  it("throws a readable error when used outside its Provider", () => {
    const { useConfig } = createRuntimeConfig<AppConfig>();
    expect(() => renderHook(() => useConfig())).toThrowError(
      /createRuntimeConfig\(\)/,
    );
  });

  it("keeps separate contexts independent", () => {
    const a = createRuntimeConfig<AppConfig>();
    const b = createRuntimeConfig<{ FLAG: boolean }>();

    const { result } = renderHook(() => a.useConfig(), {
      wrapper: ({ children }) => (
        <a.Provider config={config}>
          <b.Provider config={{ FLAG: true }}>{children}</b.Provider>
        </a.Provider>
      ),
    });
    expect(result.current.API_URL).toBe("https://api.example.com");
  });
});
