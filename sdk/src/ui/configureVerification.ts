// src/verification/ui/configureVerification.ts

import type { BackendOptions } from "../core/ChallengeProvider";

/**
 * Flexible headers for backend requests.
 *
 * Can be a static object or a function (sync or async) that resolves to a headers object.
 * The function is invoked fresh for each request to ensure up-to-date values.
 */
export type VerificationHeaders =
  | Record<string, string>
  | (() => Record<string, string> | Promise<Record<string, string>>);

/**
 * Options for configuring verification mode.
 *
 * - `mode`: "local" or "backend"
 * - `baseUrl`: base URL of the verification backend
 * - `getToken`: optional async token provider for Authorization header
 * - `allowInsecureDevelopment`: allow insecure HTTP in development
 * - `headers`: custom headers (static or function)
 * - `fetch`: custom fetch implementation
 * - `timeoutMs`: request timeout in milliseconds
 */
export type ConfigureVerificationOptions =
  | {
      baseUrl: string;
      apiKey: string;
      mode?: "backend";
      headers?: VerificationHeaders;
      allowInsecureDevelopment?: boolean;
      fetch?: typeof fetch;
      timeoutMs?: number;
      getToken?: never;
    }
  | { mode: "local" }
  | {
      mode: "backend";
      baseUrl: string;
      getToken?: () => string | Promise<string>;
      allowInsecureDevelopment?: boolean;
      headers?: VerificationHeaders;
      fetch?: typeof fetch;
      timeoutMs?: number;
    };

/**
 * Resolved verification configuration.
 *
 * - `mode`: "local" or "backend"
 * - `backend`: undefined for local, BackendOptions for backend
 */
export type VerificationConfiguration =
  | { mode: "local"; backend: undefined }
  | { mode: "backend"; backend: BackendOptions };

function validateAndNormalizeUrl(url: string, allowInsecureDevelopment: boolean): string {
  // Trim trailing slash
  const normalized = url.replace(/\/+$/, "");

  // Parse URL
  let parsed: URL;
  try {
    parsed = new URL(normalized);
  } catch {
    throw new Error(`Invalid URL: ${url}`);
  }

  // Reject credentials in URL
  if (parsed.username || parsed.password) {
    throw new Error(`URL must not contain credentials: ${url}`);
  }

  // Reject query string
  if (parsed.search) {
    throw new Error(`URL must not contain query string: ${url}`);
  }

  // Reject fragment
  if (parsed.hash) {
    throw new Error(`URL must not contain fragment: ${url}`);
  }

  // Enforce HTTPS unless development mode allows HTTP
  const protocol = parsed.protocol.toLowerCase();
  if (protocol === "https:") {
    // OK
  } else if (protocol === "http:") {
    if (!allowInsecureDevelopment) {
      throw new Error(
        `Insecure HTTP URL requires allowInsecureDevelopment: true. Got: ${url}`,
      );
    }
  } else {
    throw new Error(`URL must use http or https protocol: ${url}`);
  }

  // Reconstruct without trailing slash
  let result = `${parsed.protocol}//${parsed.host}${parsed.pathname}`;
  if (result.endsWith("/")) {
    result = result.replace(/\/+$/, "");
  }
  return result;
}

/**
 * Configure verification based on provided options.
 *
 * Validates headers and constructs BackendOptions with:
 * - baseUrl and optional allowInsecureDevelopment
 * - headers: merges Authorization (if getToken provided) with custom headers
 * - fetch and timeoutMs forwarded if provided
 *
 * Header validation:
 * - Resolves headers fresh per request if function
 * - Copies object to avoid mutation
 * - Forbids Content-Type and Content-Length (transport managed)
 * - Rejects Authorization collision with getToken
 * - Supports headers-only mode or anonymous without getToken
 *
 * @param options - Configuration options
 * @returns Resolved verification configuration
 * @throws Error if headers conflict with transport or getToken
 */
export function configureVerification(
  options: ConfigureVerificationOptions,
): VerificationConfiguration {
  if (options.mode === "local") {
    return { mode: "local", backend: undefined };
  }

  const { allowInsecureDevelopment, headers, fetch, timeoutMs } = options;
  const hosted = options.baseUrl === "default";
  const apiKey = "apiKey" in options ? options.apiKey : undefined;
  if ("apiKey" in options || hosted || !options.mode) {
    if (typeof apiKey !== "string" || !apiKey || /\s/.test(apiKey)) throw new Error("Invalid apiKey");
    if (options.getToken) throw new Error("Cannot combine apiKey and getToken");
  }
  if (hosted && headers) throw new Error("Custom headers require self-hosting");
  const baseUrl = hosted ? "https://humanly.addrite.uk" : validateAndNormalizeUrl(options.baseUrl, !!allowInsecureDevelopment);
  if (apiKey?.startsWith("sk_")) throw new Error("Never ship a secret server key");
  if (hosted && !apiKey?.startsWith("pk_")) throw new Error("A publishable pk_ app key is required");
  const getToken = options.getToken;

  /**
   * Resolves headers per request with validation.
   *
   * - If getToken provided, includes Authorization: Bearer <token>
   * - Merges custom headers (static or resolved from function)
   * - Validates no Content-Type, Content-Length, or Authorization collision
   * - Returns fresh headers object for each request
   */
  const resolveHeaders = async (): Promise<Record<string, string>> => {
    const result: Record<string, string> = {};

    if (apiKey) result["X-Humanly-Key"] = apiKey;
    if (getToken) {
      const token = await getToken();
      if (!token) throw new Error("getToken returned empty token");
      result["Authorization"] = `Bearer ${token}`;
    }

    // Resolve custom headers (static or function)
    let customHeaders: Record<string, string> = {};
    if (headers) {
      if (typeof headers === "function") {
        customHeaders = await headers();
      } else {
        customHeaders = { ...headers }; // Copy to avoid mutation
      }
    }

    // Validate and merge custom headers
    for (const [key, value] of Object.entries(customHeaders)) {
      const lowerKey = key.toLowerCase();

      if (lowerKey === "x-humanly-key" && apiKey) throw new Error("Duplicate app key");
      // Forbid Content-Type and Content-Length (transport managed)
      if (lowerKey === "content-type" || lowerKey === "content-length") {
        throw new Error(
          `Header "${key}" is transport-managed and cannot be set by configureVerification`,
        );
      }

      // Reject Authorization collision with getToken
      if (lowerKey === "authorization" && (getToken || apiKey)) {
        throw new Error(
          `Header "Authorization" is reserved for verification credentials`,
        );
      }

      result[key] = value;
    }

    return result;
  };

  const backend: BackendOptions = {
    baseUrl,
    ...(allowInsecureDevelopment !== undefined && {
      allowInsecureDevelopment,
    }),
    headers: resolveHeaders,
    ...(fetch !== undefined && { fetch }),
    ...(timeoutMs !== undefined && { timeoutMs }),
  };

  return { mode: "backend", backend };
}
