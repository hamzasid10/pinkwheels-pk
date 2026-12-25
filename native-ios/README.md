# Pink Wheel Native — Phase 5, simulator-only

This is the separate Swift/SwiftUI implementation for the existing Pink Wheel mobile
REST API. **Development fixture only; do not ship.** It is not the existing Capacitor
wrapper in `ios/App`. The distinct app name **Pink Wheel Dev** and bundle identifier
`com.pinkwheelpk.native.fixture` avoid the existing TestFlight app. This project has no
signing, archive configuration, entitlements, third-party SDKs or production URL.
The temporary app icon and light pink UI are a starting design, not final store artwork.

## Run on a Mac

Requirements: Xcode 15 or later with an iOS 17+ simulator, Node.js 24+, Python 3
(optional for regeneration). In a fresh checkout of `feature/native-ios-api-v1`:

```sh
# From the repository root, in Terminal 1:
npm run api:mock
# In Terminal 2:
open native-ios/PinkWheelNative.xcodeproj
```

Select the shared **PinkWheelNative** scheme and an installed iPhone simulator
(iOS 17+) in Xcode, then Run (Cmd-R). The project is intentionally configured
for simulator only, with signing disabled. The fixture must run on the same Mac.
The app uses `http://127.0.0.1:8787/api/v1` exclusively; do not tunnel the fixture,
change the address or open it against a real backend. MapKit may load Apple's
standard map tiles over the simulator's network; the route, positions, estimates,
accounts and Pink Wheel backend responses are entirely synthetic. No Google or
Lovable provider credential is included. The local networking ATS exception
is limited to local resources and the loopback IP (see
[Apple's local networking documentation](https://developer.apple.com/documentation/bundleresources/information-property-list/nsapptransportsecurity/nsallowslocalnetworking));
never use this HTTP setup in production.

The sign-in screen has test identities (rider, driver, applicant, stranger).
Use the built-in fixture password flow or simulated email code 123456;
**never enter actual personal data**. Signup returns an acknowledgement only:
the fixture has predetermined users. Sign out before selecting another identity.
Use two simulators for rider/driver concurrency, or alternate accounts when
testing the sequential flow (do not open two simultaneous sessions of the same
fixture identity; the mock provider shares synthetic tokens). The fixture clock is
fixed at Jan 1 2030 and all trip locations are fictional. Restart the mock server
to reset state; if a stale mock session is displayed, sign out and sign in.

## Available screens

| Flow | Implementation |
| --- | --- |
| Authentication | Test account email/password and OTP; acknowledgement-only signup, typed REST Auth, Keychain token pairs, single-flight refresh and local sign-out |
| Rider | Native MapKit map, sample pickup/drop-off or two-place fixture search, car/scooty/bike, server fare estimate and bounded offer, idempotent booking, driver quotes/counter/accept/decline, cancel, rider-only trip PIN, status/location snapshots, ratings |
| Driver | Application/vehicle fixture, mode and availability, consent and button to upload **sample** location, quote/counter acceptance/decline, arrival/start with PIN/complete, reviews and gross fare earnings, passenger mode |
| Pink Pool | Browse/search, publish fixture route, edit/cancel, seat requests and accept/decline/cancel, per-seat PIN, route start/complete, ratings |
| Activity/account | Ride history, snapshot notification feed, profile edit, capabilities and sign-out |
| Safety | Explicit simulated SOS confirmation; optional sample location/current fixture ride; saved-state and simulated provider result, status check; independently warns against relying on it for emergencies |

Use the default sample car route and recommended fare. To test negotiation, book
as rider, then driver quotes 750, rider counters 700, driver accepts counter,
rider reveals trip PIN. Driver sends a sample location with consent, marks arriving
and arrived, enters the rider's PIN, completes the ride, then rider rates it from
activity. For a pool, publish a default 13:00 route as driver and request seats
as rider; driver accepts, rider reveals seat PIN, driver enters all accepted
passenger PINs and starts/completes. Refresh the screen after switching accounts
or when testing manually. No actual travel, location sharing, alert or payout
takes place.

## Design and safety boundaries

- No WKWebView / Capacitor dependency. Native SwiftUI and MapKit; iOS 17 baseline.
- 63 typed successful API operations generated from OpenAPI; two remote APNs
  operations intentionally have no Swift binding since the server always returns
  503. Some generated bindings (raw route, reverse geocode, fare settings)
  are not separately surfaced in the UI. Legacy acceptance is deferred in the
  simulator because the fixture supports only legacy decline. No Google/Apple
  OAuth, SMS OTP, password recovery, deletion, native document uploads or live
  remote notifications. They require backend/owner approval and launch review.
- Foreground polling only; 10–15 second active-snapshot refresh and manual
  refresh. Not websocket streaming, background location, continuous physical GPS
  or production emergency handling. The fixture does not simulate actual movement
  or event delivery. The app never asks for device GPS access, push permission or
  actual emergency contacts.
- Requests fixed to loopback, no redirects, ephemeral URLSession/cookies/cache
  disabled, resource UUID and path validation, sanitized errors. Bearer and refresh
  tokens stored together in device-only Keychain; no token logging. Refresh is
  serialized, retry once on 401; user-driven mutations use same request ID within
  the draft when retry is needed. Drafts aren't persisted across app restarts:
  recover by querying active rides/routes/seat requests before retrying. Logout
  clears state and attempts remote logout; token/PIN data is not persisted in
  UserDefaults. Use synthetic sample data only.
- The Phase 4 security audit stays open; direct backend protections, actual RLS,
  SOS reliability and APNs remain production-blocking. No production credentials,
  database schema, runtime source, existing TestFlight project or release workflows
  modified. Do not enable signing or point this app to production without approval.

## Tests

Run from root (no credentials or real service):
```sh
npm run test:api
node --test native-ios/Tools/fixture_smoke.test.ts
python3 native-ios/Tools/generate_contract.py --check
python3 native-ios/Tools/generate_project.py --check
python3 native-ios/Tools/verify_project.py
```

Node tests exercise actual REST code against isolated HTTP fake upstreams. Sample
response envelopes for all 63 success operations are stored in
`Tests/Samples.json`, captured using:
```sh
node native-ios/Tools/capture_samples.ts
```
Response request IDs and some mock record IDs are intentionally nondeterministic.
All sample payloads are fake. On a Mac, select Product > Test (Cmd-U) or:
```sh
xcodebuild -project native-ios/PinkWheelNative.xcodeproj \
  -scheme PinkWheelNative -destination 'platform=iOS Simulator,name=iPhone 16' \
  -derivedDataPath native-ios/DerivedData CODE_SIGNING_ALLOWED=NO test
```
Replace iPhone 16 with an installed simulator from `xcrun simctl list devices available`.
The XCTest suite includes typed fixture envelope decoding and round trips,
explicit null encoding, path rejection, single-flight refresh/sign-out, polyline
and fare/PIN validation. An optional loopback test is skipped by default; configure
`PW_RUN_LOOPBACK=1` in the test scheme environment on a fresh running mock to run it.

**Validation limitation:** Phase 5 was authored on Linux, where Swift, Xcode,
Apple SDKs and an iOS Simulator were unavailable. The project, bindings, tests
and fixture responses were statically checked but the Swift source was not
compiled and the UI was not opened or visually verified on iOS. The XCTest suite
is provided but has not been run. Mac simulator build and interactive testing are
required before calling this app build-verified. No native iOS binary was created.

Regenerate contract and project on API/source changes:
```sh
python3 native-ios/Tools/generate_contract.py
node native-ios/Tools/capture_samples.ts
python3 native-ios/Tools/generate_project.py
```

For production readiness, read [Phase 4 audit](../docs/api-v1-security-audit.md),
[deployment gates](../docs/api-v1-deployment-readiness.md), and
[APNs requirements](../docs/api-v1-apns-readiness.md). Phase 5 is not release approval.
