import {
  createContext,
  createElement,
  useContext,
  type ReactNode,
} from "react";

// A unique sentinel so we can tell "no provider above me" apart from a provider
// that legitimately holds `undefined`/`null` as its config value.
const MISSING = Symbol("vite-runtime-config-kit/missing");

export interface RuntimeConfigProviderProps<T> {
  /** The already-loaded, already-validated runtime config. */
  config: T;
  children: ReactNode;
}

// The generic default context used by the standalone `RuntimeConfigProvider` /
// `useRuntimeConfig` pair. `createRuntimeConfig` makes its own context instead.
const DefaultContext = createContext<unknown>(MISSING);

/**
 * Provides an already-loaded runtime config to the tree. There is intentionally
 * NO fetching here: load the config with `loadRuntimeConfig` BEFORE `createRoot`
 * and pass the result in, so the whole app can rely on it being present.
 */
export function RuntimeConfigProvider<T>({
  config,
  children,
}: RuntimeConfigProviderProps<T>) {
  return createElement(
    DefaultContext.Provider,
    { value: config },
    children,
  );
}

/**
 * Reads the runtime config from the nearest {@link RuntimeConfigProvider}.
 * Throws a readable error when used outside a provider.
 */
export function useRuntimeConfig<T = unknown>(): T {
  const value = useContext(DefaultContext);
  if (value === MISSING) {
    throw new Error(
      "useRuntimeConfig must be used inside a <RuntimeConfigProvider>. " +
        "Load the config with loadRuntimeConfig() before createRoot() and " +
        "wrap your app in <RuntimeConfigProvider config={config}>.",
    );
  }
  return value as T;
}

export interface CreateRuntimeConfigResult<T> {
  Provider: (props: { config: T; children: ReactNode }) => ReactNode;
  useConfig: () => T;
}

/**
 * Creates a typed Provider/useConfig pair bound to `T`, so consumers do not need
 * to repeat the generic (`useConfig()` is already typed as `T`). Each call makes
 * its own React context - independent from the default one.
 *
 * ```ts
 * export const { Provider, useConfig } = createRuntimeConfig<AppConfig>();
 * ```
 */
export function createRuntimeConfig<T>(): CreateRuntimeConfigResult<T> {
  const Context = createContext<T | typeof MISSING>(MISSING);

  function Provider({ config, children }: { config: T; children: ReactNode }) {
    return createElement(Context.Provider, { value: config }, children);
  }

  function useConfig(): T {
    const value = useContext(Context);
    if (value === MISSING) {
      throw new Error(
        "useConfig must be used inside the Provider returned by " +
          "createRuntimeConfig(). Load the config with loadRuntimeConfig() " +
          "before createRoot() and wrap your app in <Provider config={config}>.",
      );
    }
    return value as T;
  }

  return { Provider, useConfig };
}
