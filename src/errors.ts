import type { StandardSchemaV1 } from "./standard-schema.js";

/**
 * The kind of failure that produced a {@link RuntimeConfigError}.
 *
 * - `network`  - fetch itself rejected (offline, DNS, CORS, connection reset).
 * - `timeout`  - the request was aborted because it exceeded `timeoutMs`.
 * - `http`     - the server answered with a non-2xx status. See `status`.
 * - `parse`    - the response body was not valid JSON.
 * - `validation` - the JSON was fetched and parsed, but failed the schema /
 *   `validate` check. See `issues` for the per-field details.
 */
export type RuntimeConfigErrorKind =
  | "network"
  | "timeout"
  | "http"
  | "parse"
  | "validation";

export interface RuntimeConfigErrorOptions {
  kind: RuntimeConfigErrorKind;
  url: string;
  status?: number;
  issues?: ReadonlyArray<StandardSchemaV1.Issue>;
  cause?: unknown;
}

/**
 * Single, typed error thrown by `loadRuntimeConfig`. Inspect `kind` to branch
 * (e.g. show a "config unavailable" screen for `network`/`timeout`/`http`, or a
 * "config invalid" screen for `validation`/`parse`).
 */
export class RuntimeConfigError extends Error {
  readonly name = "RuntimeConfigError";
  readonly kind: RuntimeConfigErrorKind;
  readonly url: string;
  readonly status?: number;
  readonly issues?: ReadonlyArray<StandardSchemaV1.Issue>;

  constructor(message: string, options: RuntimeConfigErrorOptions) {
    super(message);
    // Assign `cause` manually rather than via the Error constructor option, so
    // we do not depend on the ES2022 `ErrorOptions` lib typing (target ES2020).
    if (options.cause !== undefined) {
      (this as { cause?: unknown }).cause = options.cause;
    }
    this.kind = options.kind;
    this.url = options.url;
    this.status = options.status;
    this.issues = options.issues;
    // Restore the prototype chain for reliable `instanceof` when compiled to
    // older targets / bundled to CJS.
    Object.setPrototypeOf(this, RuntimeConfigError.prototype);
  }
}
