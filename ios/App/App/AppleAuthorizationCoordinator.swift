import AuthenticationServices
import Capacitor
import CryptoKit
import Foundation
import Security
import UIKit

@MainActor
final class AppleAuthorizationCoordinator: NSObject, ASAuthorizationControllerDelegate,
    ASAuthorizationControllerPresentationContextProviding {
    private var pendingCall: CAPPluginCall?
    private var rawNonce: String?
    private var authorizationController: ASAuthorizationController?
    private weak var presentationWindow: UIWindow?

    func authorize(_ call: CAPPluginCall, in window: UIWindow) {
        guard pendingCall == nil else { call.reject("Apple sign-in is already in progress.", "IN_PROGRESS"); return }
        var bytes = [UInt8](repeating: 0, count: 32)
        guard SecRandomCopyBytes(kSecRandomDefault, bytes.count, &bytes) == errSecSuccess else {
            call.reject("Could not start Apple sign-in.", "NONCE_ERROR"); return
        }
        let nonce = bytes.map { String(format: "%02x", $0) }.joined()
        let request = ASAuthorizationAppleIDProvider().createRequest()
        request.requestedScopes = [.fullName, .email]
        request.nonce = SHA256.hash(data: Data(nonce.utf8)).map { String(format: "%02x", $0) }.joined()
        let controller = ASAuthorizationController(authorizationRequests: [request])
        controller.delegate = self
        controller.presentationContextProvider = self
        pendingCall = call
        rawNonce = nonce
        presentationWindow = window
        authorizationController = controller
        controller.performRequests()
    }

    func presentationAnchor(for controller: ASAuthorizationController) -> ASPresentationAnchor {
        // The active scene owns this window for the lifetime of the authorization sheet.
        presentationWindow ?? ASPresentationAnchor()
    }

    func authorizationController(controller: ASAuthorizationController, didCompleteWithAuthorization authorization: ASAuthorization) {
        guard let call = pendingCall else { return }
        defer { reset() }
        guard let credential = authorization.credential as? ASAuthorizationAppleIDCredential,
              let rawNonce,
              let data = credential.identityToken,
              let token = String(data: data, encoding: .utf8), !token.isEmpty else {
            call.reject("Apple did not return a valid sign-in response.", "INVALID_CREDENTIAL"); return
        }
        let name = credential.fullName.map {
            PersonNameComponentsFormatter().string(from: $0).trimmingCharacters(in: .whitespacesAndNewlines)
        }
        // Apple supplies a name only on first authorization; keep it if the exchange is interrupted.
        let cachedName: String?
        do {
            cachedName = try AppleNameCache.resolve(name: name, userID: credential.user)
        } catch {
            call.reject("Unable to securely save the Apple profile. Please try again.", "PROFILE_STORAGE_ERROR"); return
        }
        var result: PluginCallResultData = ["identityToken": token, "nonce": rawNonce]
        if let cachedName { result["fullName"] = cachedName }
        call.resolve(result)
    }

    func authorizationController(controller: ASAuthorizationController, didCompleteWithError error: Error) {
        guard let call = pendingCall else { return }
        defer { reset() }
        if let appleError = error as? ASAuthorizationError, appleError.code == .canceled {
            call.reject("Apple sign-in was cancelled.", "CANCELLED")
        } else {
            call.reject("Apple sign-in could not be completed.", "APPLE_SIGN_IN_FAILED")
        }
    }

    private func reset() {
        pendingCall = nil
        rawNonce = nil
        authorizationController = nil
        presentationWindow = nil
    }
}
