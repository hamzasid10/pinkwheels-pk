# Pink Wheel TestFlight 1.0 (2)

The native Google SDK handles the callback in SceneDelegate. The Capacitor plugin passes the Google ID token and one-time nonce to the existing app session on the production auth page. The web client exchanges them with Supabase. No browser session is copied. Keep native bridge logging disabled in release builds.

## Before signing

1. Confirm the bundle ID and team against the existing TestFlight app in App Store Connect. Xcode currently uses `com.pinkwheelpk.app.test` while capacitor.config.ts says `com.pinkwheelpk.app`. Use the existing signed app's identifier for Google iOS registration. Do not create a second app.
2. In the same Google OAuth project, identify the iOS client for that bundle and the Web client accepted by the current auth backend. In the App target's user-defined build settings, set `PW_GOOGLE_IOS_ID` and `PW_GOOGLE_WEB_ID` to the respective client IDs **without** the trailing `.apps.googleusercontent.com`. Info.plist adds the suffix and the reversed iOS scheme. Never put a client secret in the app.
3. Confirm the managed auth provider accepts Google ID-token sign-in with the matching audience and nonce. If the provider does not support it, stop before release. Do not replace production OAuth credentials or disable nonce verification.
4. Install locked dependencies with `bun install --frozen-lockfile`. Run `npx cap sync ios`, review generated changes and open `ios/App/App.xcodeproj` in Xcode. Resolve GoogleSignIn-iOS and confirm build number 2 is available. Check the archive's expanded Info.plist and signing identity.
5. Test the companion web change on an authorized test setup before release. The bridge intentionally accepts only https://pinkwheelpk.com/auth. A local test must use an isolated debug target with the exact test origin and test backend. Keep the production origin check intact. Do not distribute the binary without the matching web release. Publishing the web change makes Build 1 offer email-code sign-in when Google is tapped.
6. Archive, validate and upload to the existing TestFlight app. Verify Google sign-in, cancellation, retry, sign-out, app relaunch and an existing verified driver's Drive tab on a real iPhone. Confirm email sign-in, Apple sign-in, Safari and standalone PWA behavior. Do not approve wider rollout until the native flow is verified.

## References

- https://developers.google.com/identity/sign-in/ios/start-integrating
- https://developers.google.com/identity/sign-in/ios/sign-in
- https://supabase.com/docs/guides/auth/social-sign-in/auth-google
