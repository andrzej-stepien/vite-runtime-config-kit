import { RuntimeConfigError } from "./errors.js";
import type { StandardSchemaV1 } from "./standard-schema.js";

/**
 * A plain validation function. Receives the parsed JSON and must either return
 * the typed config or throw. Throwing turns into a `validation` error.
 */
export type ValidateFn<T> = (data: unknown) => T;

export interface LoadRuntimeConfigOptions<T = unknown> {
  /** URL to fetch the JSON config from. Default: `/runtime-config.json`. */
  source?: string;
  /**
   * A Standard Schema v1 compatible schema (zod >= 3.24, valibot, arktype, ...).
   * When given, `T` is inferred from the schema output.
   */
  schema?: StandardSchemaV1<unknown, T>;
  /** A plain validation function used when no `schema` is provided. */
  validate?: ValidateFn<T>;
  /** Custom fetch implementation (e.g. for tests or a non-global fetch). */
  fetchFn?: typeof fetch;
  /** Abort the request after this many milliseconds. Default: 10000. */
  timeoutMs?: number;
  /** How many times to retry after a retryable failure. Default: 2. */
  retries?: number;
  /** Delay between retries, in milliseconds. Default: 500. */
  retryDelayMs?: number;
  /** `cache` option forwarded to fetch. Default: `no-store`. */
  cache?: RequestCache;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * One fetch attempt. Resolves with the parsed JSON on success, or throws a
 * `RuntimeConfigError` with `kind` set to `network`, `timeout`, `http` or
 * `parse`. Never runs validation - that happens once, after retries.
 */
async function fetchOnce(
  url: string,
  fetchImpl: typeof fetch,
  timeoutMs: number,
  cache: RequestCache,
): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  let response: Response;
  try {
    response = await fetchImpl(url, { signal: controller.signal, cache });
  } catch (cause) {
    // An abort we triggered surfaces as an AbortError; distinguish it from a
    // generic network failure so callers can tell "slow" from "unreachable".
    if (controller.signal.aborted) {
      throw new RuntimeConfigError(
        `Timed out after ${timeoutMs}ms fetching runtime config from ${url}`,
        { kind: "timeout", url, cause },
      );
    }
    throw new RuntimeConfigError(
      `Network error fetching runtime config from ${url}`,
      { kind: "network", url, cause },
    );
  } finally {
    clearTimeout(timer);
  }

  if (!response.ok) {
    throw new RuntimeConfigError(
      `Runtime config request to ${url} failed with HTTP ${response.status}`,
      { kind: "http", url, status: response.status },
    );
  }

  try {
    return await response.json();
  } catch (cause) {
    throw new RuntimeConfigError(
      `Runtime config from ${url} is not valid JSON`,
      { kind: "parse", url, cause },
    );
  }
}

/** Retryable failures: transient network problems, timeouts and 5xx. */
function isRetryable(error: RuntimeConfigError): boolean {
  if (error.kind === "network" || error.kind === "timeout") return true;
  if (error.kind === "http" && error.status !== undefined) {
    return error.status >= 500;
  }
  return false;
}

function formatIssues(
  issues: ReadonlyArray<StandardSchemaV1.Issue>,
): string {
  return issues
    .map((issue) => {
      const path = issue.path
        ?.map((segment) =>
          typeof segment === "object" ? String(segment.key) : String(segment),
        )
        .join(".");
      return path ? `${path}: ${issue.message}` : issue.message;
    })
    .join("; ");
}

/**
 * Fetch, parse and validate a runtime configuration JSON document.
 *
 * The core has no dependency on `window`/`document`, so it also works in SSR
 * and in Node tests. All failures are thrown as {@link RuntimeConfigError}.
 */
export async function loadRuntimeConfig<T = unknown>(
  options: LoadRuntimeConfigOptions<T> = {},
): Promise<T> {
  const {
    source = "/runtime-config.json",
    schema,
    validate,
    fetchFn,
    timeoutMs = 10000,
    retries = 2,
    retryDelayMs = 500,
    cache = "no-store",
  } = options;

  const fetchImpl = fetchFn ?? globalThis.fetch;
  if (typeof fetchImpl !== "function") {
    throw new RuntimeConfigError(
      "No fetch implementation available - pass `fetchFn` explicitly",
      { kind: "network", url: source },
    );
  }

  // --- fetch + parse, with retries on transient failures only ---
  let data: unknown;
  let attempt = 0;
  for (;;) {
    try {
      data = await fetchOnce(source, fetchImpl, timeoutMs, cache);
      break;
    } catch (error) {
      const rcError =
        error instanceof RuntimeConfigError
          ? error
          : new RuntimeConfigError(
              `Unexpected error fetching runtime config from ${source}`,
              { kind: "network", url: source, cause: error },
            );
      if (attempt < retries && isRetryable(rcError)) {
        attempt += 1;
        await delay(retryDelayMs);
        continue;
      }
      throw rcError;
    }
  }

  // --- validation (never retried) ---
  if (schema) {
    let result = schema["~standard"].validate(data);
    if (result instanceof Promise) result = await result;
    if (result.issues) {
      throw new RuntimeConfigError(
        `Runtime config from ${source} failed validation: ${formatIssues(result.issues)}`,
        { kind: "validation", url: source, issues: result.issues },
      );
    }
    return result.value;
  }

  if (validate) {
    try {
      return validate(data);
    } catch (cause) {
      const message =
        cause instanceof Error ? cause.message : String(cause);
      throw new RuntimeConfigError(
        `Runtime config from ${source} failed validation: ${message}`,
        { kind: "validation", url: source, cause },
      );
    }
  }

  return data as T;
}
