import Capacitor
import Foundation
import GoogleSignIn

private struct MainThreadGoogleRequest: @unchecked Sendable {
    weak var plugin: PinkWheelGoogleSignInPlugin?
    let call: CAPPluginCall
}

@objc(PinkWheelGoogleSignInPlugin)
public final class PinkWheelGoogleSignInPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "PinkWheelGoogleSignInPlugin"
    public let jsName = "PinkWheelGoogleSignIn"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "authorize", returnType: CAPPluginReturnPromise)
    ]
    @MainActor private var coordinator: GoogleAuthorizationCoordinator?

    @objc func authorize(_ call: CAPPluginCall) {
        let request = MainThreadGoogleRequest(plugin: self, call: call)
        DispatchQueue.main.async {
            let call = request.call
            guard let self = request.plugin,
                  let url = self.bridge?.webView?.url,
                  url.scheme?.lowercased() == "https", url.host?.lowercased() == "pinkwheelpk.com",
                  let presenter = self.bridge?.viewController,
                  presenter.view.window != nil else {
                call.reject("Google sign-in is unavailable on this page.", "UNAVAILABLE"); return
            }
            if self.coordinator == nil { self.coordinator = GoogleAuthorizationCoordinator() }
            self.coordinator?.authorize(call, presenting: presenter)
        }
    }
}
