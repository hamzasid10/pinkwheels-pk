# Pink Wheel REST API v1 — phases 1–4

This is the **development-branch contract**, not a published endpoint. It adds a
native-client API without changing the web UI, database schema, migration records,
existing TanStack server functions, or the Capacitor apps. Only requests under
`/api/v1` are intercepted by the existing server entry. The current website and
MCP routes retain their existing paths. The proposed production base URL is
`https://pinkwheelpk.com/api/v1` **after separate deployment approval**.

## Authentication and account foundation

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
The OpenAPI document can be imported into Swagger tools or Postman. Its default
is a loopback-only fixture, not a deployed backend.

## Phase 4 — isolated verification and release gate

- [Postman collection](api-v1.postman_collection.json) and [local runner instructions](api-v1-postman.md)
- [Source security audit](api-v1-security-audit.md)
- [APNs requirements](api-v1-apns-readiness.md)
- [Deployment readiness and approvals](api-v1-deployment-readiness.md)

Use Node 24+ to run `npm run test:api`, `npm run api:mock` and `npm run api:postman`.
The 65-operation contract includes two explicitly unavailable APNs operations.
The isolated fixture is appropriate for native client development, not real trips.
Production release is **NO-GO** until the documented security and staging gates
are closed. Phase 4 changes no application runtime code, schema or credentials.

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
eligibility; Phase 2 checks the existing driver application, approval, mode,
availability, licence expiry and location consent. This also supports existing
rider accounts that later become approved drivers.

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

## Phase 2 — maps, fares, rides, drivers and live tracking

All operations below require the caller's existing authenticated user access JWT.
No service-role key or new database schema is used. Exact schemas and methods are
defined in the OpenAPI contract.

| Module            | Endpoints (relative to /api/v1)                                                                                   |
| ----------------- | ----------------------------------------------------------------------------------------------------------------- |
| Maps              | POST /maps/autocomplete, /maps/place-details, /maps/reverse-geocode, /maps/route, /maps/nearby-drivers            |
| Pricing           | GET /fares; POST /fares/estimate                                                                                  |
| Account           | PATCH /me/profile (contact details, not auth credentials/roles)                                                   |
| Rider ride flow   | GET/POST /rides; GET /rides/active; GET /rides/{id}; POST /rides/{id}/cancel, /rides/{id}/dispatch                |
| Driver ride flow  | GET /drivers/rides, /drivers/rides/active; POST /rides/{id}/status, /rides/{id}/start                             |
| Offers            | GET /rides/{id}/offers, /drivers/offers; POST /offers/{id}/negotiate, /offers/{id}/respond, /drivers/dispatch     |
| Driver management | GET /drivers/me; POST /drivers/register, /drivers/vehicles, /drivers/submit, /drivers/mode, /drivers/availability |
| Location and PIN  | POST /drivers/location-consent, /drivers/location; GET /rides/{id}/tracking, /rides/{id}/pin                      |

### Native booking flow

1. Search using the Maps autocomplete and details endpoints, or reverse geocode a
   point. Route and booking points must be within the existing service bounding
   box. Use the existing Google Maps connector gateway; provider call quotas may
   apply at runtime. The adapter reads the same existing server-only Lovable and
   Google Maps environment variables (not returned to clients).
2. Request `POST /fares/estimate` with pickup, dropoff and vehicle. It computes
   distance/time and a PKR recommendation from current administrator-set fares;
   the 20% range and configured minimum are returned. No invented prices or
   route distances. Two-wheeler lookup may use DRIVE as fallback; the response
   identifies the routing mode.
3. Create a client UUID once and send it as `rideId` with pickup, dropoff,
   vehicle, `expectedRecommendedFare` and integer `proposedFare`. Server
   recalculates the route and fare and fills labels, rider identity and time
   (Asia/Karachi); the original database trigger recalculates fare and dispatches.
   A fare conflict requires a new estimate. If a write times out, check the ride
   by that UUID and retry the identical request rather than creating a new ID.
   The UUID is the existing primary key; the negotiated duplicate-ride trigger is
   the atomic guard. A concurrent admin price change after the precheck can
   affect the returned recommendation or fail the insert; the DB result is
   authoritative.
4. Poll the active ride and offers while searching, and call the scoped dispatch
   reconciliation POST when needed (not a side effect of GET). Drivers receive
   offers via the existing RPC. Send quote/counter/accept with the current
   displayed fare; DB functions atomically validate participant, expiry, driver
   location/eligibility, fare bounds and assignment. Legacy non-negotiated offers
   retain a distinct response endpoint. Preliminary API bounds checks do not
   replace the database guards.
5. Assigned driver marks arriving and arrived, then starts via the existing
   PIN-verification RPC and marks completion. Only the assigned rider may get
   the pre-start PIN. The driver API never selects or returns PINs in general
   ride details or tracking. Riders may cancel only before trip start.

### Driver onboarding and location

- Driver overview is private to the current user and includes existing vehicle
  data, application status and document verification status (no file paths;
  CNIC masked). A rider can create an incomplete driver application and save a
  vehicle. Application submission requires all seven required document metadata
  records and agreements, and changes status only to pending review. Native
  binary document upload is **not implemented** in this phase: upload via the
  existing protected web onboarding flow. Driver approval remains exclusively
  with the existing admin dashboard. Identity and vehicle edits are refused for
  locked applications; because the current schema does not make vehicle edit
  and application status an atomic operation, review this race in staging.
- To begin driving: an approved driver with valid licence, registered vehicle
  and no active passenger ride switches to Driver Mode, enables location
  sharing, goes online and uploads GPS (suggested interval 10 seconds).
  User identity is derived from Auth, timestamp from the server. Existing RLS
  and triggers control location writes and dispatch; active driver/pool trips
  must finish before switching to passenger. Disable consent before going
  offline; if an offline update fails, check current state since consent may
  already be disabled.
- Read tracking via `GET /rides/{id}/tracking` only as the assigned participant.
  Use a 5–10 second polling interval, stop on terminal states, never cache
  location. Data older than 30 seconds or no longer assigned is returned as
  null. Nearby search returns approximate rounded dots without identity.
  This is **live REST polling**, not a new WebSocket/SSE implementation.
  Existing Supabase Realtime for driver locations/ride status is not changed.
  A native client can later be verified against the existing filtered Realtime
  channels; do not subscribe to raw ride rows that contain confidential PINs.
  The current location RLS gates by active ride, not instant consent at read
  time; a recently stored point can remain available until the 30-second freshness
  window passes when consent is revoked. Instant revocation needs a compatible
  database hardening change, separately approved.

### Explicitly out of scope / future work

Native document upload/verification, Apple/Google native OAuth, SMS OTP,
password reset/account deletion, remote push delivery and device registration,
true native Realtime subscription integration and SwiftUI
application work. Existing website implementations remain untouched.
The pre-existing DB allows participant-level ride selection; the new API
redacts Trip PINs, but does not change direct Supabase permissions. Direct web
client fare inputs and PIN visibility still need separately approved compatible
database security hardening. The REST facade cannot remove existing direct
access; cross-interface race cases require staging validation. No changes to
migration files, Lovable configuration, production data or credentials.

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
signup, OTP, logout, map request, profile access, booking, offer, location or
other production operation should be used for phase 1–3 testing. Run the full existing website suite and build before any merge or
deployment. Do not modify database policies, credentials or hosting settings
without separate approval.

Before release also validate maps gateway access (restricted credentials, quota),
server fare rounding versus the live trigger, booking idempotency/concurrency,
RLS-based ride/offer/driver permissions, consent and tracking, and native
background delivery on a controlled staging database. Keep backend and app
release approval separate.

## Local tests

Run on Node.js 22.18+ (tested with Node.js 24):

```sh
npm run test:api
```

These Node tests use built-in fetch/Response objects and injected fake Auth,
PostgREST, Maps gateway and SOS transport responses. They verify request/response contracts and
API validation; mocked database triggers do not prove real SQL concurrency,
RLS or credential configuration. No npm packages are needed for this isolated suite, and it makes no
real network calls. The existing `npm test` (Vitest) and `npm run build` remain
unchanged. The new script is separate so the existing test runner and setup
do not need alteration.

Reference: [Supabase Auth HTTP API](https://supabase.com/docs/reference/self-hosting-auth)
and [Supabase API keys](https://supabase.com/docs/guides/getting-started/api-keys).

## Phase 3 — Pink Pool, safety, ratings, earnings and notification snapshots

All Phase 3 endpoints use the existing authenticated caller JWT, with explicit
ownership checks and existing RLS. No service-role key, new DB table, schema
migration, Lovable AI call or modification to the web/Capacitor routes is included.

| Module                    | Methods and paths (relative to /api/v1)                                                                                            |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Pink Pool browse & search | GET /pool/routes; POST /pool/search                                                                                                |
| Publish & manage          | POST /pool/routes; GET/PATCH /pool/routes/{id}; GET /pool/my-routes; GET /pool/routes/{id}/requests; POST /pool/routes/{id}/status |
| Seats                     | POST /pool/routes/{id}/seats; GET /pool/my-seats; POST /pool/seats/{id}/respond; GET /pool/seats/{id}/pin                          |
| Ratings                   | GET/POST /rides/{id}/rating; GET/POST /pool/seats/{id}/rating; GET /drivers/reviews                                                |
| Earnings                  | GET /drivers/earnings                                                                                                              |
| SOS                       | POST /sos; GET /sos/{id}                                                                                                           |
| Notifications             | GET /notifications; GET /notifications/capabilities                                                                                |
| Reserved push endpoints   | POST /notifications/devices; DELETE /notifications/devices/{id} (both 503 PUSH_NOT_CONFIGURED; no token storage or delivery)       |

### Pink Pool

- Driver publishes an owned registered vehicle route using a stable client routeId,
  pickup and drop-off coordinates, departure date/time in Pakistan local time,
  price per seat, flexible minutes, total seats (1–6 car, 1 two-wheeler), maximum
  route deviation (1–3 km) and notes. Existing Maps gateway resolves addresses
  and computes route distance, duration and polyline. No client supplied driver
  ID, distance, route geometry, available seats or status is accepted.
- Browse lists up to 100 upcoming routes. Search supplies departureDate, pickup,
  dropoff and seats. It matches direction and estimated perpendicular distance
  to the stored route polyline, not actual driving detour distance. Legacy routes
  without valid polyline remain browsable but cannot be matched/booked through
  this API; use existing web flow for those. No AI matcher is invoked.
- Rider reviews price and uses stable seatId and expectedFare, coordinates and
  emergencyPhone. The API validates route proximity and direction, then inserts a
  pending request. Existing SQL locks enforce duplicate and capacity restrictions
  and calculate fare from current route price. If a price edit races insertion,
  actual saved fare is returned with fareChanged=true; rider may cancel pending
  request and must review the actual fare before proceeding. Retries of the same
  existing ID return the existing record, never create another seat.
- Owner sees own route requests, accepts/declines pending, or cancels accepted
  seats; rider cancels own pending/accepted seats before route starts. Route edits
  are blocked after confirmed seats. Start requires all accepted passengers' PINs,
  verified on the server (five attempts per 15 minutes per user), and checks no
  existing active assigned ride or started pool. Complete/cancel uses existing
  DB status cascade to update passengers. No PIN or emergency contact appears
  in seat lists; only accepted rider gets own PIN before start.
- Production release gate: seat capacity/duplicate triggers use row locks, but
  existing schema does not atomically tie pool PIN confirmation to route start or
  prevent every cross-interface lifecycle race. The API uses scoped conditional
  updates, including route updated_at, but the legacy web client's direct
  Supabase permissions remain; DB-level PIN/start/seat transitions and route
  concurrency need separately approved hardening and staging tests. Pool route
  location sharing is not implemented; existing driver_locations RLS only
  permits assigned single-ride tracking.

### Ratings and earnings

Ratings share existing ratings/pool_ratings validation and driver-rating refresh
triggers. One review per completed trip; rider and driver IDs are derived from
the trip and authenticated caller. Driver reviews include both sources and omit
rater IDs; no reviews means null average. Earnings reuse driverTotals from the
existing driver profile: completed ride fares plus completed owned pool seat
fares, with each completed route counted once. These are **gross PKR fares**, not
payouts, balances, commissions or net income. History scans are bounded (5,000
rows per source / seat total, paginated in batches); oversized histories fail
rather than silently return a partial total. No live transactional snapshot is
guaranteed across concurrent updates.

### SOS

POST /sos saves an emergency complaint in the existing admin emergency queue
before any delivery attempt. Supply alertId (client UUID), rideId (own ride or
null), location (lat/lng or null) and note (max 500 chars or null). Pool riders
can send unlinked alerts, as in the existing web flow. Never link a stranger's
ride. GET /sos/{id} returns only your alert status and admin resolved flag.
Retries of the same alertId do not resend WhatsApp. If persistence succeeded but
delivery failed or runtime stopped before sending, no automatic retry exists.
Delivery is best-effort using the same Twilio connector endpoint and existing
environment variable names as the website; native API requires explicit
SOS_WHATSAPP_TO and TWILIO_WHATSAPP_FROM, as well as the existing connector
keys. Unlike the web function, it does not fall back to a hardcoded recipient.
It does not read, reveal or change secrets during development. "sent" means
provider accepted the request, not verified delivery or emergency response.
No guarantee anyone is monitoring the admin queue; the app must show local
emergency contact options, inability to save, and delivery status distinctly.
Current shared API auth/profile suspension and rate limits apply; safety flow
availability, durable delivery retry, correct monitored destination and failure
handling must be verified before release. Do not test using real emergency alerts.

### Notification preparation and missing push infrastructure

GET /notifications returns a private, bounded current-state snapshot of own ride,
offer, seat, owned route and SOS status. IDs combine resource ID, state and
timestamp; native UI may poll every 5–15 seconds while foregrounded, deduplicate
IDs locally and refresh the appropriate detail. This is not a durable event
history or unread counter; intermediate states may be missed. Offer notifications
are scoped to the driver, and rider quote updates can change ride updated_at.
No PIN, GPS, emergency message, device token, contact phone or other rider
identity is returned. There is no remote, background or lock-screen delivery.

Repository audit found no persistent private APNs device registry, APNs sender
or background dispatch/outbox worker. The Capacitor AppDelegate has registration
callbacks, which do not establish server delivery. GET /notifications/capabilities
reports the current disabled status. Reserved registration/unregistration routes
fail closed with 503 PUSH_NOT_CONFIGURED, never parsing or storing APNs tokens.
To enable remote push, separately authorize a protected device-token registry
with ownership, token rotation/revocation and account deletion handling, APNs
topic and server-side provider credentials or a connected push provider,
a trusted event delivery worker with idempotency/outbox and retry handling,
appropriate Apple entitlements, and staging/sandbox-device tests. Do not put
tokens in public profile data or user metadata. No provider credentials, Apple
team settings or existing TestFlight application are changed. No remote push
implementation or delivery is claimed until that work is approved and tested.
