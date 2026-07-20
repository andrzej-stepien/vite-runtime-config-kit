import { describe, it, expect, vi } from "vitest";
import { z } from "zod";
import {
  loadRuntimeConfig,
  RuntimeConfigError,
} from "../src/index.js";

/** Build a minimal Response-like object good enough for our code path. */
function jsonResponse(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as unknown as Response;
}

function badJsonResponse(status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => {
      throw new SyntaxError("Unexpected token < in JSON");
    },
  } as unknown as Response;
}

/** Await a promise expected to reject, returning the (typed) error. */
async function captureError(p: Promise<unknown>): Promise<RuntimeConfigError> {
  try {
    await p;
  } catch (e) {
    return e as RuntimeConfigError;
  }
  throw new Error("expected the promise to reject, but it resolved");
}

const config = { API_URL: "https://api.example.com", ENVIRONMENT: "prod" };

describe("loadRuntimeConfig - fetch + parse", () => {
  it("returns the parsed JSON on the happy path (no schema)", async () => {
    const fetchFn = vi.fn().mockResolvedValue(jsonResponse(config));
    const result = await loadRuntimeConfig({ fetchFn, retries: 0 });
    expect(result).toEqual(config);
    expect(fetchFn).toHaveBeenCalledOnce();
  });

  it("uses the default source when none is given", async () => {
    const fetchFn = vi.fn().mockResolvedValue(jsonResponse(config));
    await loadRuntimeConfig({ fetchFn, retries: 0 });
    expect(fetchFn).toHaveBeenCalledWith(
      "/runtime-config.json",
      expect.objectContaining({ cache: "no-store" }),
    );
  });

  it("forwards a custom source and cache option", async () => {
    const fetchFn = vi.fn().mockResolvedValue(jsonResponse(config));
    await loadRuntimeConfig({
      fetchFn,
      source: "/config/app.json",
      cache: "reload",
      retries: 0,
    });
    expect(fetchFn).toHaveBeenCalledWith(
      "/config/app.json",
      expect.objectContaining({ cache: "reload" }),
    );
  });

  it("throws a parse error on invalid JSON and does not retry it", async () => {
    const fetchFn = vi.fn().mockResolvedValue(badJsonResponse());
    await expect(
      loadRuntimeConfig({ fetchFn, retries: 2, retryDelayMs: 0 }),
    ).rejects.toMatchObject({ kind: "parse" });
    expect(fetchFn).toHaveBeenCalledOnce();
  });
});

describe("loadRuntimeConfig - timeout", () => {
  it("aborts a hanging request and reports kind=timeout", async () => {
    // A fetch that never resolves until aborted.
    const fetchFn = vi.fn(
      (_url: string, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            reject(new DOMException("Aborted", "AbortError"));
          });
        }),
    );

    const error = await captureError(loadRuntimeConfig({
      fetchFn: fetchFn as unknown as typeof fetch,
      timeoutMs: 20,
      retries: 0,
    }));

    expect(error).toBeInstanceOf(RuntimeConfigError);
    expect(error.kind).toBe("timeout");
  });
});

describe("loadRuntimeConfig - retries", () => {
  it("retries after a network error and then succeeds", async () => {
    const fetchFn = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce(jsonResponse(config));

    const result = await loadRuntimeConfig({
      fetchFn,
      retries: 2,
      retryDelayMs: 1,
    });
    expect(result).toEqual(config);
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it("retries after a 5xx and then succeeds", async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(null, 503))
      .mockResolvedValueOnce(jsonResponse(config));

    const result = await loadRuntimeConfig({
      fetchFn,
      retries: 2,
      retryDelayMs: 1,
    });
    expect(result).toEqual(config);
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it("waits retryDelayMs between attempts", async () => {
    vi.useFakeTimers();
    try {
      const fetchFn = vi
        .fn()
        .mockRejectedValueOnce(new TypeError("Failed to fetch"))
        .mockResolvedValueOnce(jsonResponse(config));

      const promise = loadRuntimeConfig({
        fetchFn,
        retries: 2,
        retryDelayMs: 500,
      });

      // First attempt has run and failed; the retry is still waiting.
      await vi.advanceTimersByTimeAsync(0);
      expect(fetchFn).toHaveBeenCalledTimes(1);

      await vi.advanceTimersByTimeAsync(500);
      await expect(promise).resolves.toEqual(config);
      expect(fetchFn).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("gives up after exhausting retries", async () => {
    const fetchFn = vi.fn().mockResolvedValue(jsonResponse(null, 500));
    const error = await captureError(loadRuntimeConfig({
      fetchFn,
      retries: 2,
      retryDelayMs: 0,
    }));
    expect(error).toBeInstanceOf(RuntimeConfigError);
    expect(error.kind).toBe("http");
    expect(error.status).toBe(500);
    expect(fetchFn).toHaveBeenCalledTimes(3); // 1 + 2 retries
  });

  it("does NOT retry a 404 (client error)", async () => {
    const fetchFn = vi.fn().mockResolvedValue(jsonResponse(null, 404));
    const error = await captureError(loadRuntimeConfig({
      fetchFn,
      retries: 2,
      retryDelayMs: 0,
    }));
    expect(error.kind).toBe("http");
    expect(error.status).toBe(404);
    expect(fetchFn).toHaveBeenCalledOnce();
  });
});

describe("loadRuntimeConfig - validation", () => {
  const schema = z.object({
    API_URL: z.string().url(),
    ENVIRONMENT: z.enum(["dev", "test", "prod"]),
  });

  it("validates and infers the type via a Standard Schema (zod)", async () => {
    const fetchFn = vi.fn().mockResolvedValue(jsonResponse(config));
    const result = await loadRuntimeConfig({ fetchFn, schema, retries: 0 });
    // Type is inferred: result.ENVIRONMENT is "dev" | "test" | "prod".
    expect(result.API_URL).toBe("https://api.example.com");
    expect(result.ENVIRONMENT).toBe("prod");
  });

  it("throws a validation error with issues from the schema", async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValue(jsonResponse({ API_URL: "not-a-url", ENVIRONMENT: "x" }));
    const error = await captureError(loadRuntimeConfig({ fetchFn, schema, retries: 0 }));
    expect(error).toBeInstanceOf(RuntimeConfigError);
    expect(error.kind).toBe("validation");
    expect(Array.isArray(error.issues)).toBe(true);
    expect(error.issues?.length ?? 0).toBeGreaterThan(0);
  });

  it("does NOT retry a validation failure", async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValue(jsonResponse({ API_URL: "nope", ENVIRONMENT: "x" }));
    await loadRuntimeConfig({
      fetchFn,
      schema,
      retries: 2,
      retryDelayMs: 0,
    }).catch(() => {});
    expect(fetchFn).toHaveBeenCalledOnce();
  });

  it("supports a plain validate function", async () => {
    const fetchFn = vi.fn().mockResolvedValue(jsonResponse(config));
    const result = await loadRuntimeConfig({
      fetchFn,
      retries: 0,
      validate: (data): { API_URL: string } => {
        if (
          typeof data !== "object" ||
          data === null ||
          typeof (data as Record<string, unknown>).API_URL !== "string"
        ) {
          throw new Error("API_URL is required");
        }
        return { API_URL: (data as Record<string, string>).API_URL };
      },
    });
    expect(result.API_URL).toBe("https://api.example.com");
  });

  it("turns a throwing validate function into a validation error", async () => {
    const fetchFn = vi.fn().mockResolvedValue(jsonResponse(config));
    const error = await captureError(loadRuntimeConfig({
      fetchFn,
      retries: 0,
      validate: () => {
        throw new Error("bad config");
      },
    }));
    expect(error).toBeInstanceOf(RuntimeConfigError);
    expect(error.kind).toBe("validation");
    expect(error.message).toContain("bad config");
  });

  it("supports an async Standard Schema validate result", async () => {
    const asyncSchema = {
      "~standard": {
        version: 1 as const,
        vendor: "test",
        validate: async (value: unknown) => ({ value: value as typeof config }),
      },
    };
    const fetchFn = vi.fn().mockResolvedValue(jsonResponse(config));
    const result = await loadRuntimeConfig({
      fetchFn,
      schema: asyncSchema,
      retries: 0,
    });
    expect(result).toEqual(config);
  });
});
