# Pink Wheel Supabase staging

Branch `staging/pink-wheel-ios-supabase` keeps the existing default build. Use an isolated deployment for the new backend. Do not overwrite the credentials in the live Lovable environment.

## Configuration

- Build with `npm run build -- --mode pinkwheel`. Set both public Vite variables and runtime variables listed in `.env.pinkwheel` on the isolated host. Existing host variables can override mode files.
- Set `PW_SUPABASE_SECRET_KEY` to the personal project's server-only sb_secret_ key through the deployment secret manager. Never put it in VITE_ variables or commit it.
- Configure GOOGLE_API_KEY (domain-restricted browser map key), GOOGLE_MAPS_API_KEY, TWILIO_API_KEY and LOVABLE_API_KEY in the server environment. The gateway integrations still require Lovable. Confirm SOS_WHATSAPP_TO and TWILIO_WHATSAPP_FROM with the operator before testing any outbound message.
- In Google and Apple developer settings register https://vdvigmaqvjtxvtttldwf.supabase.co/auth/v1/callback for the web OAuth flow. Enter provider secrets directly in the new project's Auth dashboard. Allow only intended app redirects. Native Swift builds require separate confirmation of bundle ID, client and callback handling.
- Node 22+ from the repo root can run `node scripts/check-pink-wheel.test.mjs` without live credentials. Run `node --env-file=.env.pinkwheel scripts/check-pink-wheel.mjs` in the staging server environment with real server secrets. This read-only check tests project configuration, privileged Auth access, enabled providers, private storage and fares. It does not exercise live Maps, Twilio, Apple or Google.

## iOS staging

Use an isolated HTTPS preview with a server runtime. Allow the exact preview /auth redirect in the personal project. For a local test build only, point Capacitor server.url at that preview, sync iOS and verify the generated config in Xcode before rebuilding. Keep the production URL out of the test build and never commit the temporary override. Test both providers, cancellation, return to the expected screen and sign-out. Verify an older build gives an update message. A build loading pinkwheelpk.com will use the currently published frontend.

## Backend verification without social login

For an isolated deployment with the server keys supplied through the host, run

```sh
node --env-file=.env.pinkwheel scripts/check-pink-wheel.mjs --backend-only
```

This checks email, project identity settings, access to the admin endpoint, private storage and fare data. It checks only the presence of external gateway credentials. Run the default check again after the developer enables Google and Apple. The limited check cannot establish release readiness.

## Verified on the destination

A temporary Lovable preview verified the saved PW_SUPABASE_SECRET_KEY against the private driver-docs bucket settings and three vehicle fares. The temporary test page was removed and the editor returned to main. No publish was performed. Lovable's default build still points at the old project.

Database transactions with the new grants covered driver availability, dispatch, quoting, countering, acceptance, arrival, rejecting a wrong PIN, starting with the correct PIN, completion and ending rider tracking access. Additional rollback tests covered Pink Pool seat acceptance and cancellation, driver registration, admin review, contact and saved-place records, and writing an SOS complaint without sending an alert. Access tests covered profiles, ride history and document visibility for 23 accounts. These were database role tests. Device sessions, real-time delivery and outbound alerts still require independent testing.

## Release gates

1. Check role grants separately from RLS. The personal project now has RLS-restricted grants for authenticated booking, driver availability and registration, document review, Pink Pool, complaints, saved locations, emergency contacts and ratings. Check any additional administrative operations individually. There are no anonymous table grants. Verify a rider cannot read unrelated trips, documents or precise driver locations. Dashboard uploads rely on driver folder paths, not owner_id.
2. With test accounts verify email signup, recovery, Google and Apple login, private document access, a nearby matching driver receiving a request, quote, counter, acceptance, location tracking and completion. Test realtime reconnect, cancellation and declined requests. Use a controlled recipient for SOS.
3. Freeze new writes at the original backend during a planned cutover. Verify no active trips, reconcile new or changed rows, Auth identities and documents. Keep old sessions and stale GPS out. Confirm counts and integrity again.
4. Switch only after checks pass. Retain the previous deployment and backend. If rollback is necessary, stop writes and reconcile any post-switch changes before reverting. Do not allow two independent writable dispatch systems.
