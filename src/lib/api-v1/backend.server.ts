import { ApiError, unavailable, upstreamInvalid } from "./errors.ts";

export type JsonObject = Record<string, unknown>;
export interface BackendReply {
  status: number;
  data: unknown;
}
export const readTables = [
  "profiles",
  "user_roles",
  "drivers",
  "vehicles",
  "driver_documents",
  "fare_settings",
  "app_settings",
  "ride_requests",
  "ride_offers",
  "driver_locations",
  "emergency_contacts",
  "pool_routes",
  "pool_seat_requests",
  "ratings",
  "pool_ratings",
  "complaints",
] as const;
export type ReadTable = (typeof readTables)[number];
export const writeTables = [
  "profiles",
  "drivers",
  "vehicles",
  "ride_requests",
  "driver_locations",
  "pool_routes",
  "pool_seat_requests",
  "ratings",
  "pool_ratings",
  "complaints",
] as const;
export type WriteTable = (typeof writeTables)[number];
export const rideRpcs = [
  "nearby_drivers",
  "dispatch_tick",
  "rider_driver_quotes",
  "driver_negotiation_offers",
  "driver_offer_fare_limits",
  "negotiate_ride_offer",
  "respond_ride_offer",
  "start_assigned_ride",
] as const;
export type RideRpc = (typeof rideRpcs)[number];
export interface Backend {
  auth(
    path: string,
    method: "GET" | "POST",
    body?: JsonObject,
    token?: string,
  ): Promise<BackendReply>;
  read(table: ReadTable, parameters: URLSearchParams, token: string): Promise<BackendReply>;
  write(
    table: WriteTable,
    method: "POST" | "PATCH",
    parameters: URLSearchParams,
    body: JsonObject,
    token: string,
    upsert?: boolean,
  ): Promise<BackendReply>;
  rpc(name: RideRpc, body: JsonObject, token: string): Promise<BackendReply>;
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
    method: "GET" | "POST" | "PATCH",
    body?: JsonObject,
    token?: string,
    prefer?: string,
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
    if (prefer) headers.set("Prefer", prefer);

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
      if (!readTables.includes(table)) throw upstreamInvalid();
      if (!token) throw unavailable();
      return call(`/rest/v1/${table}?${parameters.toString()}`, "GET", undefined, token);
    },
    write(table, method, parameters, body, token, upsert = false) {
      if (!writeTables.includes(table) || !token || (method !== "POST" && method !== "PATCH"))
        throw upstreamInvalid();
      if (upsert && (method !== "POST" || table !== "driver_locations")) throw upstreamInvalid();
      // Ratings and safety alerts are append-only for mobile clients.
      if (method !== "POST" && ["ratings", "pool_ratings", "complaints"].includes(table))
        throw upstreamInvalid();
      // PATCH must always be explicitly scoped; controllers additionally check ownership.
      if (
        method === "PATCH" &&
        !["id", "user_id"].some((k) => parameters.get(k)?.startsWith("eq."))
      )
        throw upstreamInvalid();
      return call(
        `/rest/v1/${table}?${parameters.toString()}`,
        method,
        body,
        token,
        upsert ? "resolution=merge-duplicates,return=representation" : "return=representation",
      );
    },
    rpc(name, body, token) {
      if (!rideRpcs.includes(name) || !token) throw upstreamInvalid();
      return call(`/rest/v1/rpc/${name}`, "POST", body, token);
    },
  };
}
