import {
  authFailed,
  ApiError,
  forbidden,
  invalidInput,
  unauthorized,
  upstreamInvalid,
} from "./errors.ts";
import {
  createSupabaseBackend,
  type Backend,
  type BackendReply,
  type JsonObject,
} from "./backend.server.ts";
import { fingerprint, RateLimiter } from "./rate-limit.ts";
import {
  bearerToken,
  emailValue,
  exactKeys,
  isObject,
  isUuid,
  jsonBody,
  stringValue,
} from "./validation.ts";

import { createMaps, type Maps } from "./maps.server.ts";
import { handlePhase2, matchPhase2 } from "./phase2.server.ts";
import { handlePhase3, matchPhase3 } from "./phase3.server.ts";
import { createSosTransport, type SosTransport } from "./safety.server.ts";
import type { Actor, Role } from "./ride-types.ts";

const base = "/api/v1";
export function isApiV1Path(path: string): boolean {
  return path === base || path.startsWith(base + "/");
}

function isRole(value: unknown): value is Role {
  return value === "rider" || value === "driver" || value === "admin";
}
function ok(result: BackendReply): boolean {
  return result.status >= 200 && result.status < 300;
}
function isAuthRejection(status: number): boolean {
  return [400, 401, 403, 404, 422].includes(status);
}
function session(result: BackendReply) {
  if (!ok(result)) {
    if (isAuthRejection(result.status)) throw authFailed();
    throw upstreamInvalid();
  }
  const d = result.data;
  if (
    !isObject(d) ||
    typeof d["access_token"] !== "string" ||
    !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(d["access_token"]) ||
    d["access_token"].length > 8192 ||
    typeof d["refresh_token"] !== "string" ||
    !d["refresh_token"] ||
    d["refresh_token"].length > 4096 ||
    typeof d["expires_in"] !== "number" ||
    !Number.isSafeInteger(d["expires_in"]) ||
    d["expires_in"] <= 0 ||
    !isObject(d["user"]) ||
    !isUuid(d["user"]["id"])
  ) {
    throw upstreamInvalid();
  }
  // Avoid forwarding provider user metadata, identities, or OAuth provider tokens.
  return {
    accessToken: d["access_token"],
    refreshToken: d["refresh_token"],
    expiresIn: d["expires_in"],
    tokenType: "Bearer",
    userId: d["user"]["id"],
  };
}

async function authenticate(backend: Backend, token: string): Promise<Actor> {
  // Validate with the configured Auth service; never trust decoded client claims.
  const user = await backend.auth("/user", "GET", undefined, token);
  if (!ok(user)) {
    if (isAuthRejection(user.status)) throw unauthorized();
    throw upstreamInvalid();
  }
  if (!isObject(user.data) || !isUuid(user.data["id"])) throw upstreamInvalid();
  const id = user.data["id"];
  const [profiles, roles] = await Promise.all([
    backend.read(
      "profiles",
      new URLSearchParams({
        select: "id,full_name,phone,city,location_sharing,suspended",
        id: `eq.${id}`,
        limit: "1",
      }),
      token,
    ),
    backend.read(
      "user_roles",
      new URLSearchParams({
        select: "role,user_id",
        user_id: `eq.${id}`,
        limit: "10",
      }),
      token,
    ),
  ]);
  // A missing, suspended, or inaccessible profile is never treated as an active user.
  if ([profiles.status, roles.status].includes(401)) throw unauthorized();
  if ([profiles.status, roles.status].includes(403)) throw forbidden();
  if (!ok(profiles) || !ok(roles) || !Array.isArray(profiles.data) || !Array.isArray(roles.data)) {
    throw upstreamInvalid();
  }
  if (profiles.data.length === 0 || roles.data.length === 0) throw forbidden();
  if (profiles.data.length !== 1) throw upstreamInvalid();
  const profile: unknown = profiles.data[0];
  if (
    !isObject(profile) ||
    profile["id"] !== id ||
    typeof profile["suspended"] !== "boolean" ||
    typeof profile["full_name"] !== "string" ||
    typeof profile["location_sharing"] !== "boolean" ||
    !(profile["phone"] === null || typeof profile["phone"] === "string") ||
    !(profile["city"] === null || typeof profile["city"] === "string")
  )
    throw upstreamInvalid();
  if (profile["suspended"]) throw forbidden();
  const resolvedRoles: Role[] = [];
  for (const row of roles.data as unknown[]) {
    if (!isObject(row) || row["user_id"] !== id || !isRole(row["role"])) throw upstreamInvalid();
    if (!resolvedRoles.includes(row["role"])) resolvedRoles.push(row["role"]);
  }
  return {
    userId: id,
    roles: resolvedRoles.sort(),
    profile: {
      id,
      fullName: profile["full_name"],
      phone: profile["phone"],
      city: profile["city"],
      locationSharing: profile["location_sharing"],
    },
  };
}

/** Future resource handlers must derive roles from the server-verified actor, never from input. */
export function requireRole(actor: Pick<Actor, "roles">, ...allowed: Role[]): void {
  if (!allowed.some((role) => actor.roles.includes(role))) throw forbidden();
}

function json(requestId: string, status: number, payload: JsonObject, extra?: HeadersInit) {
  const headers = new Headers(extra);
  headers.set("Content-Type", "application/json; charset=utf-8");
  headers.set("Cache-Control", "no-store");
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("X-Request-Id", requestId);
  return new Response(JSON.stringify({ ...payload, requestId }), {
    status,
    headers,
  });
}

interface ApiOptions {
  backend?: Backend;
  limiter?: RateLimiter;
  maps?: Maps;
  sos?: SosTransport;
  now?: () => Date;
}
const routes = {
  "/health": "GET",
  "/auth/login": "POST",
  "/auth/signup": "POST",
  "/auth/otp": "POST",
  "/auth/verify": "POST",
  "/auth/refresh": "POST",
  "/auth/logout": "POST",
  "/me": "GET",
} as const;
type RoutePath = keyof typeof routes;
const isRoute = (path: string): path is RoutePath => Object.hasOwn(routes, path);
const minute = 60_000;
const quarterHour = 15 * minute;

export function createApiV1Handler(options: ApiOptions = {}) {
  const backend =
    options.backend ??
    createSupabaseBackend(() => ({
      url: process.env["SUPABASE_URL"],
      key: process.env["SUPABASE_PUBLISHABLE_KEY"],
    }));
  const limit = options.limiter ?? new RateLimiter();
  const maps = options.maps ?? createMaps();
  const sos = options.sos ?? createSosTransport();
  const now = options.now ?? (() => new Date());

  const byIdentity = async (kind: string, value: string, max: number, window: number) => {
    limit.take(`${kind}:${await fingerprint(value)}`, max, window);
  };

  return async (request: Request): Promise<Response> => {
    const requestId = crypto.randomUUID();
    try {
      const url = new URL(request.url);
      const path = url.pathname.slice(base.length);
      const phase2 = matchPhase2(path);
      const phase3 = matchPhase3(path);
      const methods = isRoute(path) ? routes[path] : (phase2?.methods ?? phase3?.methods);
      if (!isApiV1Path(url.pathname) || !methods) {
        throw new ApiError(404, "NOT_FOUND", "API endpoint not found.");
      }
      if (!methods.split(", ").includes(request.method)) {
        return json(
          requestId,
          405,
          {
            error: {
              code: "METHOD_NOT_ALLOWED",
              message: "Method not allowed.",
            },
          },
          {
            Allow: methods,
          },
        );
      }
      // Native clients need no CORS; deny cross-origin browser requests.
      const origin = request.headers.get("Origin");
      if (origin !== null && origin !== url.origin) throw forbidden();
      if (url.search)
        throw new ApiError(
          400,
          "INVALID_INPUT",
          "Query parameters are not supported for this endpoint.",
        );
      const success = (data: unknown, status = 200) => json(requestId, status, { data });
      if (path === "/health") return success({ status: "ok", version: "v1" });

      // Instance-wide budget caps upstream work. No spoofable forwarded-IP header is trusted.
      limit.take("global:api", 600, minute);
      if (phase2 || phase3) {
        const token = bearerToken(request);
        await byIdentity("session", token, 60, minute);
        const actor = await authenticate(backend, token);
        await byIdentity("user", actor.userId, 60, minute);
        requireRole(actor, "rider", "driver", "admin");
        const context = { backend, token, actor, now, limit: byIdentity };
        const result = phase2
          ? await handlePhase2(context, maps, phase2, request)
          : await handlePhase3(context, maps, sos, phase3!, request);
        return success(result.data, result.status);
      }
      if (path === "/me" || path === "/auth/logout") {
        const token = bearerToken(request);
        await byIdentity("session", token, 60, minute);
        if (path === "/me") {
          const actor = await authenticate(backend, token);
          await byIdentity("user", actor.userId, 60, minute);
          requireRole(actor, "rider", "driver", "admin");
          return success(actor);
        }
        const result = await backend.auth("/logout?scope=local", "POST", undefined, token);
        if (!ok(result)) {
          if (isAuthRejection(result.status)) throw unauthorized();
          throw upstreamInvalid();
        }
        return success({ signedOut: true });
      }

      limit.take("global:auth", 300, minute);
      const body = await jsonBody(request);

      if (path === "/auth/refresh") {
        exactKeys(body, ["refreshToken"]);
        const token = stringValue(body["refreshToken"], 1, 4096);
        if (/\s/.test(token)) throw invalidInput();
        await byIdentity("refresh", token, 30, minute);
        return success(
          session(
            await backend.auth("/token?grant_type=refresh_token", "POST", {
              refresh_token: token,
            }),
          ),
        );
      }

      const email = emailValue(body["email"]);
      if (path === "/auth/login") {
        exactKeys(body, ["email", "password"]);
        const password = stringValue(body["password"], 1, 1024);
        await byIdentity("login", email, 8, quarterHour);
        return success(
          session(
            await backend.auth("/token?grant_type=password", "POST", {
              email,
              password,
            }),
          ),
        );
      }

      if (path === "/auth/signup") {
        exactKeys(body, ["email", "password", "fullName", "phone", "role"]);
        const password = stringValue(body["password"], 8, 1024);
        const fullName = stringValue(body["fullName"], 2, 100).trim();
        if (
          fullName.length < 2 ||
          Array.from(fullName).some((c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127)
        )
          throw invalidInput();
        const phone = stringValue(body["phone"], 8, 16);
        if (!/^\+[1-9]\d{6,14}$/.test(phone)) throw invalidInput();
        const role = body["role"];
        if (role !== "rider" && role !== "driver") throw invalidInput();
        // Signup and OTP send share a budget for the normalized address.
        await byIdentity("email-send", email, 4, quarterHour);
        const result = await backend.auth("/signup", "POST", {
          email,
          password,
          data: { full_name: fullName, phone, role },
        });
        if (!ok(result) && !isAuthRejection(result.status)) throw upstreamInvalid();
        // Same response for already-registered or provider-rejected addresses.
        // Users with an account can try sign-in or resend; never forward identities.
        return success({ accepted: true }, 202);
      }

      if (path === "/auth/otp") {
        exactKeys(body, ["email", "purpose"]);
        const purpose = body["purpose"];
        if (purpose !== "signin" && purpose !== "signup") throw invalidInput();
        await byIdentity("email-send", email, 4, quarterHour);
        const result =
          purpose === "signup"
            ? await backend.auth("/resend", "POST", { email, type: "signup" })
            : await backend.auth("/otp", "POST", { email, create_user: false });
        if (!ok(result) && !isAuthRejection(result.status)) throw upstreamInvalid();
        return success({ accepted: true }, 202);
      }

      if (path === "/auth/verify") {
        exactKeys(body, ["email", "code", "purpose"]);
        const code = stringValue(body["code"], 6, 6);
        const purpose = body["purpose"];
        if (!/^\d{6}$/.test(code) || (purpose !== "signin" && purpose !== "signup"))
          throw invalidInput();
        await byIdentity("verify", email, 10, quarterHour);
        return success(
          session(
            await backend.auth("/verify", "POST", {
              email,
              token: code,
              type: purpose === "signup" ? "signup" : "email",
            }),
          ),
        );
      }
      throw new ApiError(404, "NOT_FOUND", "API endpoint not found.");
    } catch (error) {
      const safe =
        error instanceof ApiError
          ? error
          : new ApiError(500, "INTERNAL_ERROR", "The request could not be completed.");
      const headers = new Headers();
      if (safe.retryAfter !== undefined) headers.set("Retry-After", String(safe.retryAfter));
      if (safe.status === 401) headers.set("WWW-Authenticate", "Bearer");
      // Do not log request data, credentials, or raw provider errors.
      return json(
        requestId,
        safe.status,
        { error: { code: safe.code, message: safe.message } },
        headers,
      );
    }
  };
}

export const handleApiV1 = createApiV1Handler();
