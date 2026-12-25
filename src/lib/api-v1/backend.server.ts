import { ApiError, unavailable, upstreamInvalid } from "./errors.ts";

export type JsonObject = Record<string, unknown>;
export interface BackendReply {
  status: number;
  data: unknown;
}
export interface Backend {
  auth(
    path: string,
    method: "GET" | "POST",
    body?: JsonObject,
    token?: string,
  ): Promise<BackendReply>;
  read(
    table: "profiles" | "user_roles",
    parameters: URLSearchParams,
    token: string,
  ): Promise<BackendReply>;
}

export interface BackendConfig {
  url: string | undefined;
  key: string | undefined;
}

/** Accept existing publishable keys or legacy anon JWTs, never a service-role key. */
export function isPublishableKey(key: string): boolean {
  if (key.startsWith("sb_publishable_")) return key.length > "sb_publishable_".length;
  if (!/^[\w-]+\.[\w-]+\.[\w-]+$/.test(key)) return false;
  try {
    const part = key.split(".")[1];
    if (!part) return false;
    const claims: unknown = JSON.parse(atob(part.replace(/-/g, "+").replace(/_/g, "/")));
    return !!claims && typeof claims === "object" && "role" in claims && claims.role === "anon";
  } catch {
    return false;
  }
}

/**
 * Uses the same Supabase Auth and PostgREST gateway as the existing web app.
 * No service role, session storage, environment mutations, or browser credentials.
 */
export function createSupabaseBackend(
  getConfig: () => BackendConfig,
  fetcher: typeof fetch = fetch,
): Backend {
  async function call(
    path: string,
    method: "GET" | "POST",
    body?: JsonObject,
    token?: string,
  ): Promise<BackendReply> {
    const { url, key } = getConfig();
    if (!url || !key || !isPublishableKey(key)) throw unavailable();
    let endpoint: URL;
    try {
      const base = new URL(url);
      if (
        base.protocol !== "https:" ||
        base.username ||
        base.password ||
        base.search ||
        base.hash ||
        (base.pathname !== "/" && base.pathname !== "")
      )
        throw unavailable();
      endpoint = new URL(path, base);
      if (endpoint.origin !== base.origin) throw unavailable();
    } catch {
      throw unavailable();
    }

    const headers = new Headers({ apikey: key, Accept: "application/json" });
    // Opaque publishable keys belong in apikey, not Authorization.
    // For legacy anon JWTs, preserve the existing gateway's bearer behavior.
    if (token) headers.set("Authorization", `Bearer ${token}`);
    else if (!key.startsWith("sb_publishable_")) headers.set("Authorization", `Bearer ${key}`);
    if (body !== undefined) headers.set("Content-Type", "application/json");

    let response: Response;
    try {
      response = await fetcher(endpoint, {
        method,
        headers,
        redirect: "error",
        cache: "no-store",
        signal: AbortSignal.timeout(10_000),
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    } catch {
      throw unavailable();
    }
    if (!response.ok) {
      // Never return, parse, or log provider error details.
      try {
        await response.body?.cancel();
      } catch {
        /* discard provider body */
      }
      if (response.status === 429)
        throw new ApiError(429, "RATE_LIMITED", "Too many requests. Try again later.", 60);
      if (response.status >= 500) throw unavailable();
      return { status: response.status, data: null };
    }
    if (response.status === 204) return { status: response.status, data: null };
    try {
      const raw = await response.text();
      return { status: response.status, data: raw ? JSON.parse(raw) : null };
    } catch {
      throw upstreamInvalid();
    }
  }

  // Internal endpoint paths only; never accept a user-controlled URL.
  const authPaths = new Set([
    "/token?grant_type=password",
    "/token?grant_type=refresh_token",
    "/signup",
    "/otp",
    "/resend",
    "/verify",
    "/user",
    "/logout?scope=local",
  ]);
  return {
    auth(path, method, body, token) {
      if (!authPaths.has(path)) throw upstreamInvalid();
      return call(`/auth/v1${path}`, method, body, token);
    },
    read(table, parameters, token) {
      if (table !== "profiles" && table !== "user_roles") throw upstreamInvalid();
      if (!token) throw unavailable();
      return call(`/rest/v1/${table}?${parameters.toString()}`, "GET", undefined, token);
    },
  };
}
