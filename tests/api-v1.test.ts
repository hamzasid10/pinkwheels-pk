import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { createApiV1Handler, isApiV1Path, requireRole } from "../src/lib/api-v1/handler.server.ts";
import { createSupabaseBackend, isPublishableKey } from "../src/lib/api-v1/backend.server.ts";
import { RateLimiter } from "../src/lib/api-v1/rate-limit.ts";

const userId = "9e528c8a-a357-43ec-a478-fb420a64b0a1";
const otherId = "9e528c8a-a357-43ec-a478-fb420a64b0a2";
const access = "header.payload.signature"; // deliberately fake; never sent to a real service
const refresh = "fake-refresh-token";
const key = "sb_publishable_test_only";
const baseUrl = "https://pinkwheel.test";
const upstreamUrl = "https://auth-backend.test";
const session = {
  access_token: access,
  refresh_token: refresh,
  expires_in: 3600,
  token_type: "bearer",
  user: { id: userId, email: "test@example.test", user_metadata: { role: "admin" } },
  provider_token: "never-return-me",
};
const profile = {
  id: userId,
  full_name: "Example User",
  phone: null,
  city: "Lahore",
  location_sharing: false,
  suspended: false,
};
type Seen = { path: string; method: string; headers: Headers; body: unknown };
type Behavior = (call: Seen) => Response | Promise<Response> | undefined;

function response(data: unknown, status = 200): Response {
  return Response.json(data, { status });
}

function setup(behavior?: Behavior, limiter?: RateLimiter) {
  const calls: Seen[] = [];
  const fetcher: typeof fetch = async (input, init) => {
    const u = new URL(String(input));
    assert.equal(u.origin, upstreamUrl);
    assert.equal(init?.redirect, "error");
    assert.equal(init?.cache, "no-store");
    assert.ok(init?.signal);
    const call = {
      path: u.pathname + u.search,
      method: init?.method ?? "GET",
      headers: new Headers(init?.headers),
      body: typeof init?.body === "string" ? JSON.parse(init.body) : null,
    };
    calls.push(call);
    const result = await behavior?.(call);
    if (result !== undefined) return result;
    if (u.pathname === "/auth/v1/user")
      return response({ id: userId, user_metadata: { role: "admin" } });
    if (u.pathname === "/rest/v1/profiles") return response([profile]);
    if (u.pathname === "/rest/v1/user_roles") return response([{ user_id: userId, role: "rider" }]);
    if (u.pathname === "/auth/v1/token" || u.pathname === "/auth/v1/verify")
      return response(session);
    if (u.pathname === "/auth/v1/logout") return new Response(null, { status: 204 });
    return response({});
  };
  const backend = createSupabaseBackend(() => ({ url: upstreamUrl, key }), fetcher);
  const handle = createApiV1Handler({ backend, ...(limiter ? { limiter } : {}) });
  function request(path: string, method = "GET", body?: unknown, headers: HeadersInit = {}) {
    const h = new Headers(headers);
    if (body !== undefined && !h.has("Content-Type")) h.set("Content-Type", "application/json");
    return handle(
      new Request(baseUrl + "/api/v1" + path, {
        method,
        headers: h,
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    );
  }
  return { request, handle, calls };
}

const bearer = { Authorization: "Bearer " + access };
const login = { email: "test@example.test", password: "test-password" };

test("route boundary matches only the v1 namespace", () => {
  for (const path of ["/api/v1", "/api/v1/", "/api/v1/me"]) assert.equal(isApiV1Path(path), true);
  for (const path of ["/", "/auth", "/api/v10", "/api/v1x/me", "/mcp", "/dashboard"])
    assert.equal(isApiV1Path(path), false);
});
test("health is local liveness, with no Supabase call or cache", async () => {
  const { request, calls } = setup();
  const r = await request("/health");
  assert.equal(r.status, 200);
  const b = await r.json();
  assert.deepEqual(b.data, { status: "ok", version: "v1" });
  assert.equal(r.headers.get("x-request-id"), b.requestId);
  assert.equal(r.headers.get("cache-control"), "no-store");
  assert.equal(r.headers.get("x-content-type-options"), "nosniff");
  assert.equal(calls.length, 0);
});
test("unknown endpoints and wrong methods are JSON errors", async () => {
  const { request, calls } = setup();
  assert.equal((await request("/not-a-route")).status, 404);
  const wrong = await request("/auth/login");
  assert.equal(wrong.status, 405);
  assert.equal(wrong.headers.get("allow"), "POST");
  assert.equal((await wrong.json()).error.code, "METHOD_NOT_ALLOWED");
  assert.equal(calls.length, 0);
});
test("cross-origin requests and query strings are denied", async () => {
  const { request, calls } = setup();
  const r = await request("/auth/login", "POST", login, { Origin: "https://evil.test" });
  assert.equal(r.status, 403);
  assert.equal(r.headers.get("access-control-allow-origin"), null);
  assert.equal((await request("/health?token=bad")).status, 400);
  assert.equal(calls.length, 0);
});
test("login reuses password grant and returns only the mobile session contract", async () => {
  const { request, calls } = setup();
  const r = await request("/auth/login", "POST", {
    email: " Test@Example.Test ",
    password: login.password,
  });
  assert.equal(r.status, 200);
  assert.deepEqual((await r.json()).data, {
    accessToken: access,
    refreshToken: refresh,
    expiresIn: 3600,
    tokenType: "Bearer",
    userId,
  });
  assert.equal(calls[0]?.path, "/auth/v1/token?grant_type=password");
  assert.deepEqual(calls[0]?.body, login);
  assert.equal(calls[0]?.headers.get("apikey"), key);
  assert.equal(calls[0]?.headers.get("authorization"), null);
  assert.equal(r.headers.get("set-cookie"), null);
});
test("wrong passwords do not reveal provider details", async () => {
  const { request } = setup(() => response({ message: "sensitive upstream detail" }, 400));
  const r = await request("/auth/login", "POST", login);
  assert.equal(r.status, 401);
  assert.equal(r.headers.get("www-authenticate"), "Bearer");
  const text = await r.text();
  assert.match(text, /AUTH_FAILED/);
  assert.doesNotMatch(text, /sensitive upstream detail|test-password/);
});
test("input validation, extra fields and incorrect media type fail before fetch", async () => {
  const { request, calls } = setup();
  assert.equal((await request("/auth/login", "POST", { ...login, role: "admin" })).status, 400);
  assert.equal((await request("/auth/login", "POST", { ...login, email: "bad" })).status, 400);
  assert.equal((await request("/auth/login", "POST", { ...login, password: "" })).status, 400);
  assert.equal(
    (await request("/auth/login", "POST", login, { "Content-Type": "text/plain" })).status,
    415,
  );
  assert.equal(calls.length, 0);
});
test("invalid JSON, primitive body and oversized streaming body are rejected", async () => {
  const { handle, calls } = setup();
  function req(body: string, length?: string) {
    return new Request(baseUrl + "/api/v1/auth/login", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(length ? { "Content-Length": length } : {}),
      },
      body,
    });
  }
  assert.equal((await handle(req("{"))).status, 400);
  assert.equal((await handle(req("null"))).status, 400);
  assert.equal((await handle(req("[]"))).status, 400);
  assert.equal((await handle(req("{}", "8193"))).status, 413);
  assert.equal((await handle(req("x".repeat(8193), "2"))).status, 413);
  assert.equal(calls.length, 0);
});
test("signup reuses the verified signup flow and only rider/driver metadata", async () => {
  const { request, calls } = setup();
  const body = { ...login, fullName: " Example User ", phone: "+923001234567", role: "driver" };
  const r = await request("/auth/signup", "POST", body);
  assert.equal(r.status, 202);
  assert.deepEqual((await r.json()).data, { accepted: true });
  assert.equal(calls[0]?.path, "/auth/v1/signup");
  assert.deepEqual(calls[0]?.body, {
    ...login,
    data: { full_name: "Example User", phone: body.phone, role: "driver" },
  });
  assert.equal((await request("/auth/signup", "POST", { ...body, role: "admin" })).status, 400);
  assert.equal((await request("/auth/signup", "POST", { ...body, phone: "fake" })).status, 400);
  assert.equal(calls.length, 1);
});
test("signup response is generic if provider rejects existing email", async () => {
  const { request } = setup(() => response({ error: "already registered" }, 422));
  const r = await request("/auth/signup", "POST", {
    ...login,
    fullName: "Example User",
    phone: "+923001234567",
    role: "rider",
  });
  assert.equal(r.status, 202);
  assert.deepEqual((await r.json()).data, { accepted: true });
});
test("OTP signin does not create users and signup explicitly resends", async () => {
  const { request, calls } = setup();
  assert.equal(
    (await request("/auth/otp", "POST", { email: login.email, purpose: "signin" })).status,
    202,
  );
  assert.deepEqual(calls[0]?.body, { email: login.email, create_user: false });
  assert.equal(calls[0]?.path, "/auth/v1/otp");
  assert.equal(
    (await request("/auth/otp", "POST", { email: login.email, purpose: "signup" })).status,
    202,
  );
  assert.equal(calls[1]?.path, "/auth/v1/resend");
  assert.deepEqual(calls[1]?.body, { email: login.email, type: "signup" });
});
test("OTP provider account-existence errors are generic", async () => {
  const { request } = setup(() => response({ msg: "user not found" }, 400));
  const r = await request("/auth/otp", "POST", { email: login.email, purpose: "signin" });
  assert.equal(r.status, 202);
  assert.deepEqual((await r.json()).data, { accepted: true });
});
test("verified OTP routes to correct provider type and preserves leading zeros", async () => {
  const { request, calls } = setup();
  for (const purpose of ["signin", "signup"]) {
    const r = await request("/auth/verify", "POST", {
      email: login.email,
      code: "012345",
      purpose,
    });
    assert.equal(r.status, 200);
    assert.equal((await r.json()).data.userId, userId);
  }
  assert.deepEqual(
    calls.map((c) => c.body),
    [
      { email: login.email, token: "012345", type: "email" },
      { email: login.email, token: "012345", type: "signup" },
    ],
  );
  assert.equal(
    (
      await request("/auth/verify", "POST", {
        email: login.email,
        code: "12345",
        purpose: "signin",
      })
    ).status,
    400,
  );
});
test("refresh exchanges existing token without storing a session", async () => {
  const { request, calls } = setup();
  const r = await request("/auth/refresh", "POST", { refreshToken: refresh });
  assert.equal(r.status, 200);
  assert.equal(calls[0]?.path, "/auth/v1/token?grant_type=refresh_token");
  assert.deepEqual(calls[0]?.body, { refresh_token: refresh });
  assert.equal((await r.json()).data.refreshToken, refresh);
});
test("logout revokes only caller's Supabase session", async () => {
  const { request, calls } = setup();
  assert.equal((await request("/auth/logout", "POST")).status, 401);
  const r = await request("/auth/logout", "POST", undefined, bearer);
  assert.equal(r.status, 200);
  assert.deepEqual((await r.json()).data, { signedOut: true });
  assert.equal(calls[0]?.path, "/auth/v1/logout?scope=local");
  assert.equal(calls[0]?.headers.get("authorization"), bearer.Authorization);
});
test("missing, malformed and invalid bearer tokens cannot read profiles", async () => {
  const { request, calls } = setup(() => response({ msg: "expired" }, 401));
  assert.equal((await request("/me")).status, 401);
  assert.equal(
    (await request("/me", "GET", undefined, { Authorization: "Bearer fake" })).status,
    401,
  );
  assert.equal((await request("/me", "GET", undefined, bearer)).status, 401);
  assert.equal(calls.length, 1);
  assert.equal(calls[0]?.path, "/auth/v1/user");
});
test("profile and role queries use caller JWT and verified user ID, not JWT metadata", async () => {
  const { request, calls } = setup();
  const r = await request("/me", "GET", undefined, bearer);
  assert.equal(r.status, 200);
  assert.deepEqual((await r.json()).data, {
    userId,
    roles: ["rider"],
    profile: {
      id: userId,
      fullName: "Example User",
      phone: null,
      city: "Lahore",
      locationSharing: false,
    },
  });
  assert.equal(calls.length, 3);
  for (const call of calls) {
    assert.equal(call.headers.get("authorization"), bearer.Authorization);
    assert.equal(call.headers.get("apikey"), key);
  }
  const p = calls.find((c) => c.path.startsWith("/rest/v1/profiles?"));
  const roles = calls.find((c) => c.path.startsWith("/rest/v1/user_roles?"));
  assert.equal(new URL(p!.path, upstreamUrl).searchParams.get("id"), "eq." + userId);
  assert.equal(new URL(roles!.path, upstreamUrl).searchParams.get("user_id"), "eq." + userId);
});
test("suspended or missing profiles and unassigned roles fail closed", async () => {
  for (const variant of ["suspended", "missing", "no roles"]) {
    const { request } = setup((c) => {
      if (c.path.startsWith("/rest/v1/profiles?") && variant === "suspended")
        return response([{ ...profile, suspended: true }]);
      if (c.path.startsWith("/rest/v1/profiles?") && variant === "missing") return response([]);
      if (c.path.startsWith("/rest/v1/user_roles?") && variant === "no roles") return response([]);
      return undefined;
    });
    assert.equal((await request("/me", "GET", undefined, bearer)).status, 403, variant);
  }
});
test("mismatched profile or role owner is never returned", async () => {
  for (const table of ["profiles", "user_roles"]) {
    const { request } = setup((c) =>
      c.path.startsWith("/rest/v1/" + table)
        ? response(
            table === "profiles"
              ? [{ ...profile, id: otherId }]
              : [{ user_id: otherId, role: "admin" }],
          )
        : undefined,
    );
    assert.equal((await request("/me", "GET", undefined, bearer)).status, 502);
  }
});
test("future role guard denies unauthorized operations", () => {
  assert.throws(() => requireRole({ roles: ["rider"] }, "admin"), /cannot access/);
  assert.doesNotThrow(() => requireRole({ roles: ["driver"] }, "rider", "driver"));
});
test("per-identity login limit normalizes email and expires; other identity has independent budget", async () => {
  let now = 1000;
  const { request, calls } = setup(undefined, new RateLimiter(() => now));
  for (let n = 0; n < 8; n++)
    assert.equal((await request("/auth/login", "POST", login)).status, 200);
  const ninth = await request("/auth/login", "POST", { ...login, email: " TEST@example.test " });
  assert.equal(ninth.status, 429);
  assert.equal(ninth.headers.get("retry-after"), "900");
  assert.equal(calls.length, 8);
  assert.equal(
    (await request("/auth/login", "POST", { ...login, email: "other@example.test" })).status,
    200,
  );
  now += 900_000;
  assert.equal((await request("/auth/login", "POST", login)).status, 200);
});
test("signup and OTP share an email-send limit", async () => {
  const { request, calls } = setup();
  const data = { email: login.email, purpose: "signin" };
  for (let n = 0; n < 4; n++) assert.equal((await request("/auth/otp", "POST", data)).status, 202);
  const r = await request("/auth/signup", "POST", {
    ...login,
    fullName: "Example User",
    phone: "+923001234567",
    role: "rider",
  });
  assert.equal(r.status, 429);
  assert.equal(calls.length, 4);
});
test("limiter is bounded and does not evict live quota buckets", () => {
  let now = 0;
  const limit = new RateLimiter(() => now, 2);
  limit.take("a", 1, 1000);
  limit.take("b", 1, 1000);
  assert.throws(() => limit.take("c", 1, 1000), /Too many/);
  assert.throws(() => limit.take("a", 1, 1000), /Too many/);
  now = 1001;
  assert.doesNotThrow(() => limit.take("c", 1, 1000));
});
test("upstream rate limits and outages are sanitized", async () => {
  for (const status of [429, 503]) {
    const { request } = setup(() => response({ why: "provider-secret" }, status));
    const r = await request("/auth/otp", "POST", { email: login.email, purpose: "signin" });
    assert.equal(r.status, status);
    assert.doesNotMatch(await r.text(), /provider-secret/);
  }
});
test("network failures and malformed upstream sessions produce safe errors", async () => {
  const down = setup(() => {
    throw new Error("internal fetch secret");
  });
  assert.equal((await down.request("/auth/login", "POST", login)).status, 503);
  const bad = setup(() => response({ access_token: "wrong" }));
  assert.equal((await bad.request("/auth/login", "POST", login)).status, 502);
});
test("backend rejects missing environment and service keys without a network request", async () => {
  let attempted = false;
  const fetcher: typeof fetch = async () => {
    attempted = true;
    return response(session);
  };
  for (const config of [
    { url: undefined, key },
    { url: upstreamUrl, key: undefined },
    { url: upstreamUrl, key: "sb_secret_fake" },
    { url: "http://insecure.test", key },
    { url: "https://user:password@backend.test", key },
  ]) {
    const backend = createSupabaseBackend(() => config, fetcher);
    const handle = createApiV1Handler({ backend });
    const r = await handle(
      new Request(baseUrl + "/api/v1/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(login),
      }),
    );
    assert.equal(r.status, 503);
  }
  assert.equal(attempted, false);
});
test("legacy anon key format is supported, service_role rejected", async () => {
  const makeKey = (role: string) =>
    "header." + Buffer.from(JSON.stringify({ role })).toString("base64url") + ".signature";
  assert.equal(isPublishableKey(makeKey("anon")), true);
  assert.equal(isPublishableKey(makeKey("service_role")), false);
  const anon = makeKey("anon");
  const backend = createSupabaseBackend(
    () => ({ url: upstreamUrl, key: anon }),
    async (_input, init) => {
      const headers = new Headers(init?.headers);
      assert.equal(headers.get("apikey"), anon);
      assert.equal(headers.get("authorization"), "Bearer " + anon);
      return response(session);
    },
  );
  assert.equal((await backend.auth("/token?grant_type=password", "POST", login)).status, 200);
});

test("OTP guesses share a normalized email quota across purposes", async () => {
  const { request, calls } = setup(() => response({}, 400));
  for (let n = 0; n < 10; n++) {
    const r = await request("/auth/verify", "POST", {
      email: login.email,
      purpose: n % 2 ? "signup" : "signin",
      code: "000000",
    });
    assert.equal(r.status, 401);
  }
  const blocked = await request("/auth/verify", "POST", {
    email: "TEST@example.test",
    purpose: "signin",
    code: "000001",
  });
  assert.equal(blocked.status, 429);
  assert.equal(calls.length, 10);
});
test("OpenAPI retains the eight foundation routes and their actual auth requirements", async () => {
  const spec = JSON.parse(
    readFileSync(new URL("../docs/api-v1.openapi.json", import.meta.url), "utf8"),
  );
  const { request, calls } = setup();
  const methods: Record<string, string> = {
    "/health": "get",
    "/auth/login": "post",
    "/auth/signup": "post",
    "/auth/otp": "post",
    "/auth/verify": "post",
    "/auth/refresh": "post",
    "/auth/logout": "post",
    "/me": "get",
  };
  assert.ok(Object.keys(methods).every((path) => Object.hasOwn(spec.paths, path)));
  for (const [path, method] of Object.entries(methods)) {
    const op = spec.paths[path][method];
    assert.deepEqual(
      op.security,
      path === "/me" || path === "/auth/logout" ? [{ bearerAuth: [] }] : [],
    );
    const wrong = await request(path, method === "get" ? "POST" : "GET");
    assert.equal(wrong.status, 405);
    assert.equal(wrong.headers.get("allow"), method.toUpperCase());
  }
  assert.equal(calls.length, 0);
});
