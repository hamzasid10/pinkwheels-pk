# Pink Wheel REST API v1 — phase 1

This is the **development-branch contract**, not a published endpoint. It adds a small
native-client API without changing the web UI, database schema, migration records,
existing TanStack server functions, or the Capacitor apps. Only requests under
`/api/v1` are intercepted by the existing server entry. The current website and
MCP routes retain their existing paths. The proposed production base URL is
`https://pinkwheelpk.com/api/v1` **after separate deployment approval**.

## Implemented endpoints

| Method | Path (relative to /api/v1) | Auth                                                   |
| ------ | -------------------------- | ------------------------------------------------------ |
| GET    | /health                    | None; liveness only                                    |
| POST   | /auth/login                | Email/password                                         |
| POST   | /auth/signup               | Existing Supabase signup; rider/driver only            |
| POST   | /auth/otp                  | Email code or signup resend                            |
| POST   | /auth/verify               | Email + six-digit code                                 |
| POST   | /auth/refresh              | Refresh token in JSON body                             |
| POST   | /auth/logout               | User access JWT; current session only                  |
| GET    | /me                        | User access JWT; own profile and server-resolved roles |

Full request/response schemas: [api-v1.openapi.json](api-v1.openapi.json).
The OpenAPI document can be imported into Swagger tools or Postman. No production
URL is enabled as a default server in the spec.

## Reusing existing infrastructure

The server-side adapter calls the same Supabase Auth and PostgREST interfaces as
the web app. It reads only the existing `SUPABASE_URL` and
`SUPABASE_PUBLISHABLE_KEY` environment variables, accepts the publishable or legacy
anon key format, uses `apikey` and the caller's user JWT, and rejects service-role
keys. No credentials are checked into these files. Never supply a service key.

Auth validates access tokens remotely through its user endpoint before the API
reads profiles and roles. Data queries use the caller's token and explicit
ownership filters, so current RLS still applies. Roles come from `user_roles`,
never editable user metadata. A missing, suspended or inaccessible profile or
missing role is rejected. A driver's role does not establish verified/online
eligibility; future ride handlers must retain the existing eligibility checks.

Signup forwards the existing metadata shape and allows rider/driver only. Signup
and OTP requests return a uniform 202 rather than revealing account existence or
provider responses; this is not confirmation that a message was delivered.
Existing email templates, provider configuration and verification triggers are
unchanged. Email OTP is implemented; SMS OTP, native Google/Apple OAuth, password
recovery and account deletion are deferred pending configuration and security
review. The current website flows remain usable.

## Native client contract

- Send JSON for requests with a body; never place credentials or tokens in a URL.
- Store access and refresh tokens in the iOS Keychain; never log them.
- For protected calls, send `Authorization: Bearer <access-token>`.
- Refresh once after expiry using the refresh token; serialize concurrent
  refresh requests, replace both tokens atomically, and retry the original
  request once. Prompt sign-in if refresh fails.
- Sign out the current session then clear local tokens even if the server returns 401. Previously issued JWTs may remain valid until expiry; do not treat
  logout as immediate global access-token revocation.
- Every response has `data` or `error: { code, message }`, plus `requestId`;
  honor 429 Retry-After and retain request IDs (not credentials) for support.
- The native client requires no CORS. Cross-origin browser requests are denied;
  same-origin requests still require bearer auth for protected methods.

## Security and production release gates

Phase 1 includes strict allowlists, an 8 KiB streamed body cap, input limits,
bounded in-process rate limiting (normalized email/token fingerprints plus a
process-wide budget), upstream timeout and no redirects, no-store JSON responses,
sanitized errors and an explicit route boundary. The limiter is local to the
running API instance, resets on restart, and is **not a distributed abuse-control
solution**. Before production, configure a shared edge/API limiter and upstream
Auth quotas; evaluate account-targeted denial-of-service and load policies.
The API does not rely on caller-supplied forwarded IPs. Auth gateway verification
and RLS remain authoritative; this facade cannot prevent callers from using
existing Supabase interfaces directly.

Before release, verify the Lovable runtime forwards API paths, has the existing
environment values, accepts modern/legacy keys, and supports the Auth endpoints,
email templates and OTP types in a controlled test project. Confirm session
refresh/logout behavior, RLS, suspension and role permissions end-to-end. No live
signup, OTP, logout, profile access or other mutation should be used for phase 1
testing. Run the full existing website suite and build before any merge or
deployment. Do not modify database policies, credentials or hosting settings
without separate approval.

Future phases: maps and fares, rides/dispatch/negotiation, protected tracking
and Realtime, Pink Pool, ratings, SOS, earnings, push delivery and native SwiftUI.
Trip PIN and trusted fare inputs need separately approved compatible hardening.

## Local tests

Run on Node.js 22.18+ (tested with Node.js 24):

```sh
npm run test:api
```

These Node tests use built-in fetch/Response objects and injected fake upstream
responses. No npm packages are needed for this isolated suite, and it makes no
real network calls. The existing `npm test` (Vitest) and `npm run build` remain
unchanged. The new script is separate so the existing test runner and setup
do not need alteration.

Reference: [Supabase Auth HTTP API](https://supabase.com/docs/reference/self-hosting-auth)
and [Supabase API keys](https://supabase.com/docs/guides/getting-started/api-keys).
