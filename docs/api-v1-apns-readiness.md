# APNs requirements — not enabled

Phase 3 exposed push-related contracts but deliberately returns 503 for remote notification
registration/delivery operations pending infrastructure. Phase 4 does not enable push, create
Apple credentials, alter capabilities, modify database tables or send notifications.

## Owner and Apple Developer prerequisites

- Confirm the actual existing App Store Connect app and explicit bundle identifier; the source
  Xcode project contains `com.pinkwheelpk.app.test`, which may not be the final production identifier.
  Do not rename or recreate the existing TestFlight application without approval.
- Confirm Apple Developer Team ID, bundle ID/topic, Push Notifications capability,
  appropriate provisioning/signing and the signed binary's `aps-environment` entitlement.
  No tracked entitlement file/configuration proving push signing was identified. Existing Capacitor
  callbacks/dependencies are not proof of entitlement or delivery.
- Owner-approved APNs signing key (.p8), key identifier, Team ID and authorized topic.
  Store private key server-side in a restricted secret manager only. No private credentials in
  Git, Swift source, app bundle, Postman, console logs or chat.
- Verify sandbox vs production token/environment. Development provisioning generally uses sandbox;
  TestFlight distribution uses production APNs. Never send a sandbox token to production
  or test a real production user's device.

## Proposed architecture (requires separate approval)

1. Native SwiftUI app requests authorization when contextual, registers for remote notifications,
   receives token or failure via application delegate, and submits its token over authenticated TLS.
   Registration changes may occur; upsert rotating tokens scoped to user, app topic, environment
   and installation. Re-register as appropriate; revoke on logout, account deletion or invalidation.
2. Add a private server-owned token registry: ownership authorization, encryption at rest,
   unique token fingerprint within topic/environment, status and last-seen, minimal metadata.
   Disallow token reads by unrelated users; never log raw device tokens.
3. Use a durable transactional outbox linked to committed ride/pool events, deduplication key,
   retry/expiry and least-privilege worker; verify hosting supports outbound HTTP/2 and
   scheduled/queued processing. Do not introduce a new platform or database migration without approval.
4. Send to Apple via HTTP/2 over TLS. Use an ES256 provider JWT with key/team identifiers,
   cache/refresh within Apple guidance (no more often than 20 min; within token's 1-hour validity).
   Select `api.sandbox.push.apple.com` or `api.push.apple.com` according to token environment.
   Supply correct apns-topic, push-type and expiry; generic alert text and opaque reference
   only. Never send trip PINs, GPS, contact details or private fare/identity info in a payload.
   On open, re-fetch the referenced resource through the authenticated API.
5. Process response codes: APNs success means accepted, not displayed or delivered. Handle
   invalid tokens/permanent errors without repeated sends, invalidate inactive tokens (410)
   unless newer registration supersedes the response, and bounded retry/backoff for throttling
   and transient server errors per Apple guidance. Record redacted result/status and request ID.
6. Push is an optimization; reconnect/poll authorized snapshots after wake, missed alerts or
   network loss. Never depend on APNs as the sole emergency communication method.

## Real-device test gate

- Separately approved isolated environment, fake accounts and designated tester devices.
- Validate signed entitlement/topic/environment; opt-in/denial, rotation, logout, account switch,
  foreground/background, terminated/suspended behavior and authenticated deep links.
- Verify rejection of cross-account token access, no secrets/PII in payload/logs, duplicate event
  handling; simulate expiry, revoked tokens, throttling, outage and worker restarts.
- Sandbox on development signed device; TestFlight with production APNs on an explicitly isolated
  backend and designated devices only. No publish, build submission, key creation or real send authorized here.

## Apple references

- [Registering your app with APNs](https://developer.apple.com/documentation/usernotifications/registering-your-app-with-apns)
- [APNs environment entitlement](https://developer.apple.com/documentation/bundleresources/entitlements/aps-environment)
- [Setting up a remote notification server](https://developer.apple.com/documentation/usernotifications/setting-up-a-remote-notification-server)
- [Token-based connection](https://developer.apple.com/documentation/usernotifications/establishing-a-token-based-connection-to-apns)
- [Handling APNs responses](https://developer.apple.com/documentation/usernotifications/handling-notification-responses-from-apns)
