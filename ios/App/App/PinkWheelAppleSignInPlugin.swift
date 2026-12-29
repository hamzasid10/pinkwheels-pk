import Capacitor
import Foundation

/// Capacitor gives each plugin call to one invocation; it is consumed only on the main queue.
private struct MainThreadAppleRequest: @unchecked Sendable {
    weak var plugin: PinkWheelAppleSignInPlugin?
    let call: CAPPluginCall
}

/// The bridge may invoke plugin methods off the main thread; Apple UI is handed to the coordinator.
@objc(PinkWheelAppleSignInPlugin)
public final class PinkWheelAppleSignInPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "PinkWheelAppleSignInPlugin"
    public let jsName = "PinkWheelAppleSignIn"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "authorize", returnType: CAPPluginReturnPromise)
    ]
    @MainActor private var coordinator: AppleAuthorizationCoordinator?

    @objc func authorize(_ call: CAPPluginCall) {
        let request = MainThreadAppleRequest(plugin: self, call: call)
        DispatchQueue.main.async {
            let call = request.call
            guard let self = request.plugin else { call.reject("Apple sign-in is unavailable.", "UNAVAILABLE"); return }
            // The app loads remote content. Only the expected first-party page may invoke this bridge.
            guard let url = self.bridge?.webView?.url,
                  url.scheme?.lowercased() == "https", url.host?.lowercased() == "pinkwheelpk.com",
                  let window = self.bridge?.viewController?.view.window else {
                call.reject("Apple sign-in is unavailable on this page.", "UNAVAILABLE"); return
            }
            if self.coordinator == nil { self.coordinator = AppleAuthorizationCoordinator() }
            self.coordinator?.authorize(call, in: window)
        }
    }
}
