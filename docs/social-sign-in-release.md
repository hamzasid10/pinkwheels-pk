# Pink Wheel social sign-in — App Store release checklist

This change keeps web Google OAuth on Lovable's existing route while adding direct Apple OAuth and native iOS provider authentication. No provider secrets are committed. Do not release the change until the settings and real-device tests below pass.

## 1. Apple Developer and Lovable

- The actual Xcode Debug and Release bundle ID in this repo is **com.pinkwheelpk.app.test** (Capacitor configuration separately says com.pinkwheelpk.app; do not change the signed TestFlight bundle identifier without confirming the existing App Store Connect record).
- Enable **Sign in with Apple** on the existing App ID in Apple Developer → Certificates, Identifiers & Profiles. The app now includes the corresponding entitlement. Refresh the provisioning profile/signing settings.
- Create an Apple Services ID for web sign-in, linked to the same primary App ID. Add the exact domains and return URLs presented in Lovable's guided setup. Create a Sign in with Apple key, not an App Store Connect upload key.
- In Lovable → More → Users → Settings → Apple, choose Start setup / your own credentials and enter the Services ID, Team ID and key securely in the UI. Do not put the private key, client secret or token in source control. Follow the [Lovable Apple guide](https://docs.lovable.dev/features/apple-auth).
- Confirm the backend's Apple provider accepts the native iOS App ID as an allowed token audience as well as the web Services ID. In Supabase this is the Apple Client IDs list, with web Services ID first. If Lovable Classic does not expose native audience configuration, ask Lovable support to enable it. Do not weaken audience or nonce verification.
- Verify the exact callback URL returned by the Supabase-compatible Apple provider and that https://pinkwheelpk.com/auth is an allowed app redirect.
- For classic Lovable credentials, schedule rotation before the Apple client secret expires (six months).
- Account deletion still requires Apple's token revocation. The current account-deletion endpoint deletes the Supabase user but does not revoke Apple tokens. Before release, implement secure server-side exchange/revocation of the Apple authorization code and token lifecycle; don't store provider private keys or refresh tokens in JS, logs, or public tables.

## 2. Google Cloud and Lovable

- Configure your own Google Cloud OAuth consent screen with Pink Wheel app name, verified domain, privacy policy and terms. Set publishing/test audience appropriately.
- Create a Web OAuth client. In Lovable → More → Users → Settings → Google, keep Google enabled and switch to "Your own credentials". Enter the web client ID/secret securely; add and select the exact redirect URLs shown by Lovable. Existing Google web users should retain their accounts; test with an existing user before rollout.
- Create a separate iOS OAuth client in the same Google project using the actual signed bundle ID from Xcode. Confirm the backend Google provider accepts the iOS and Web OAuth client IDs as token audiences and supports Google ID-token exchange. If the Lovable Cloud Classic settings don't expose this, request support; don't point to another database or disable token checks.
- In `ios/App/App/Info.plist`, add `GIDClientID` (the iOS client ID), `GIDServerClientID` (web/server client ID), and a `CFBundleURLTypes` entry with `CFBundleURLSchemes` containing the reversed iOS client ID (e.g. `com.googleusercontent.apps.<your-id>`). These IDs are public; the web client SECRET is never included in the iOS app.
- Official guides: [Google sign-in for iOS](https://developers.google.com/identity/sign-in/ios/start-integrating/) and [Lovable Google credentials](https://docs.lovable.dev/features/google-auth).

## 3. New build and test

This branch requires a new signed iOS build. Old TestFlight builds lack the native plugin. Test the new build against a staging/preview version of the updated site or publish when ready, as the app loads the production site. The native bridge is restricted to the HTTPS Pink Wheel production auth page; for staging use a separately signed test build with its exact URL allowlisted in the native plugin. Run `npm ci`, `npm test`, `npm run build`, then `npx cap sync ios` and resolve the Swift package dependency in Xcode. Check Xcode signing and archive on a Mac. The Google SDK is pinned in the Xcode project, not the Capacitor-managed Package.swift. Upload a new build number via TestFlight only after the provider configuration is complete.

- Test browser Apple and Google on iPhone and desktop, including dismissal/denial and correct return to /auth then /dashboard or safe requested route.
- Test Google in the iOS TestFlight app; should use Google's system authentication, not WKWebView. Test Apple native consent and Hide My Email. Verify new and existing accounts, logout, cancellation, and no duplicate users.
- Verify passenger/driver routing, email/password and OTP recovery remain unchanged; confirm reviewer demo credentials and account deletion (including Apple token revocation).
- No App Store submission until these pass.
