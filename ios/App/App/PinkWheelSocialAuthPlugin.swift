import AuthenticationServices
import Capacitor
import GoogleSignIn
import UIKit
import WebKit

/// Native system authentication. Provider tokens are passed directly to
/// Supabase for verification; never trust a user ID from the web view.
@objc(PinkWheelSocialAuthPlugin)
public class PinkWheelSocialAuthPlugin: CAPPlugin, CAPBridgedPlugin,
    ASAuthorizationControllerDelegate, ASAuthorizationControllerPresentationContextProviding {
    public let identifier = "PinkWheelSocialAuthPlugin"
    public let jsName = "PinkWheelSocialAuth"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "signIn", returnType: CAPPluginReturnPromise)
    ]

    private var pending: CAPPluginCall?
    private var appleController: ASAuthorizationController?
    private var anchor: ASPresentationAnchor?

    private var isTrustedPage: Bool {
        guard let url = bridge?.webView?.url else { return false }
        return url.scheme == "https" && url.host == "pinkwheelpk.com" && url.path == "/auth"
    }

    @objc func signIn(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard self.isTrustedPage else {
                call.reject("Sign-in is only available on Pink Wheel.", "UNTRUSTED_ORIGIN")
                return
            }
            guard self.pending == nil else {
                call.reject("Sign-in is already in progress.", "BUSY")
                return
            }
            guard let provider = call.getString("provider"),
                  let nonce = call.getString("nonce"),
                  nonce.count == 64, nonce.allSatisfy({ $0.isHexDigit }),
                  let presenter = self.bridge?.viewController,
                  let window = presenter.view.window else {
                call.reject("Sign-in could not be started.", "INVALID_REQUEST")
                return
            }
            self.pending = call
            self.anchor = window

            switch provider {
            case "apple":
                let request = ASAuthorizationAppleIDProvider().createRequest()
                request.requestedScopes = [.fullName, .email]
                request.nonce = nonce
                let controller = ASAuthorizationController(authorizationRequests: [request])
                controller.delegate = self
                controller.presentationContextProvider = self
                self.appleController = controller
                controller.performRequests()
            case "google":
                self.googleSignIn(presenter: presenter, nonce: nonce)
            default:
                self.finishError("Unsupported sign-in method.", code: "INVALID_REQUEST")
            }
        }
    }

    private func googleSignIn(presenter: UIViewController, nonce: String) {
        guard let clientID = Bundle.main.object(forInfoDictionaryKey: "GIDClientID") as? String,
              clientID.hasSuffix(".apps.googleusercontent.com"),
              let serverID = Bundle.main.object(forInfoDictionaryKey: "GIDServerClientID") as? String,
              serverID.hasSuffix(".apps.googleusercontent.com") else {
            finishError("Google sign-in is not configured.", code: "NOT_CONFIGURED")
            return
        }
        let reversed = clientID.split(separator: ".").reversed().joined(separator: ".")
        let types = Bundle.main.object(forInfoDictionaryKey: "CFBundleURLTypes") as? [[String: Any]] ?? []
        guard types.contains(where: { ($0["CFBundleURLSchemes"] as? [String])?.contains(reversed) == true }) else {
            finishError("Google sign-in callback is not configured.", code: "NOT_CONFIGURED")
            return
        }
        GIDSignIn.sharedInstance.configuration = GIDConfiguration(clientID: clientID, serverClientID: serverID)
        GIDSignIn.sharedInstance.signOut()
        GIDSignIn.sharedInstance.signIn(
            withPresenting: presenter, hint: nil, additionalScopes: nil, nonce: nonce
        ) { [weak self] result, error in
            DispatchQueue.main.async {
                guard let self = self else { return }
                if let error = error {
                    let nsError = error as NSError
                    self.finishError("Google sign-in could not be completed.",
                                     code: nsError.code == GIDSignInErrorCode.canceled.rawValue ? "CANCELLED" : "PROVIDER_ERROR")
                    return
                }
                guard let user = result?.user, let token = user.idToken?.tokenString else {
                    self.finishError("Google did not return an identity token.", code: "PROVIDER_ERROR")
                    return
                }
                let accessToken = user.accessToken.tokenString
                // The app session is maintained by Supabase, not by the Google SDK.
                GIDSignIn.sharedInstance.signOut()
                self.finishSuccess(["idToken": token, "accessToken": accessToken])
            }
        }
    }

    public func presentationAnchor(for controller: ASAuthorizationController) -> ASPresentationAnchor {
        return anchor ?? ASPresentationAnchor()
    }

    public func authorizationController(controller: ASAuthorizationController,
                                        didCompleteWithAuthorization authorization: ASAuthorization) {
        guard let credential = authorization.credential as? ASAuthorizationAppleIDCredential,
              let data = credential.identityToken,
              let token = String(data: data, encoding: .utf8) else {
            finishError("Apple did not return an identity token.", code: "PROVIDER_ERROR")
            return
        }
        finishSuccess(["idToken": token])
    }

    public func authorizationController(controller: ASAuthorizationController, didCompleteWithError error: Error) {
        let cancelled = (error as? ASAuthorizationError)?.code == .canceled
        finishError("Apple sign-in could not be completed.", code: cancelled ? "CANCELLED" : "PROVIDER_ERROR")
    }

    private func finishSuccess(_ value: [String: Any]) {
        let call = pending
        clearPending()
        if isTrustedPage {
            call?.resolve(value)
        } else {
            call?.reject("Sign-in page changed.", "UNTRUSTED_ORIGIN")
        }
    }

    private func finishError(_ message: String, code: String) {
        let call = pending
        clearPending()
        call?.reject(message, code)
    }

    private func clearPending() {
        pending = nil
        appleController = nil
        anchor = nil
    }
}

class PinkWheelBridgeViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(PinkWheelSocialAuthPlugin())
    }
}
