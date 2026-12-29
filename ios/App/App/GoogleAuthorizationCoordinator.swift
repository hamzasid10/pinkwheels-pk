import Capacitor
import GoogleSignIn
import UIKit

private struct GoogleCall: @unchecked Sendable {
    let value: CAPPluginCall
}

@MainActor
final class GoogleAuthorizationCoordinator {
    private var signingIn = false

    func authorize(_ call: CAPPluginCall, presenting viewController: UIViewController) {
        guard !signingIn else { call.reject("Google sign-in is already in progress.", "IN_PROGRESS"); return }
        signingIn = true
        let request = GoogleCall(value: call)
        Task { @MainActor in
            defer { signingIn = false }
            do {
                let result = try await GIDSignIn.sharedInstance.signIn(withPresenting: viewController)
                guard let token = result.user.idToken?.tokenString, !token.isEmpty else {
                    request.value.reject("Google did not return an identity token.", "SIGN_IN_FAILED"); return
                }
                request.value.resolve(["identityToken": token, "accessToken": result.user.accessToken.tokenString])
            } catch {
                let error = error as NSError
                if error.domain == kGIDSignInErrorDomain && error.code == GIDSignInError.canceled.rawValue {
                    request.value.reject("Google sign-in was cancelled.", "CANCELLED")
                } else {
                    request.value.reject("Google sign-in failed. Please try again.", "SIGN_IN_FAILED")
                }
            }
        }
    }
}
