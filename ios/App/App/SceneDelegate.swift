import UIKit
import Capacitor
import GoogleSignIn
import CryptoKit

class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        guard let windowScene = scene as? UIWindowScene else { return }

        window = UIWindow(windowScene: windowScene)
        window?.rootViewController = PinkWheelController()
        window?.makeKeyAndVisible()

        SceneDelegateProxy.shared.scene(scene, willConnectTo: session, options: connectionOptions)
    }

    func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
        let otherURLs = URLContexts.filter { !GIDSignIn.sharedInstance.handle($0.url) }
        if !otherURLs.isEmpty {
            SceneDelegateProxy.shared.scene(scene, openURLContexts: Set(otherURLs))
        }
    }

    func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
        SceneDelegateProxy.shared.scene(scene, continue: userActivity)
    }
}

final class PinkWheelController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        super.capacitorDidLoad()
        bridge?.registerPluginInstance(PinkWheelGoogle())
    }
}

@objc(PinkWheelGoogle)
final class PinkWheelGoogle: CAPPlugin, CAPBridgedPlugin {
    let identifier = "PinkWheelGoogle"
    let jsName = "PinkWheelGoogle"
    let pluginMethods = [CAPPluginMethod(name: "signIn", returnType: CAPPluginReturnPromise)]
    private var pending = false

    private var authorizedPage: Bool {
        guard let url = bridge?.webView?.url else { return false }
        return url.scheme == "https" && url.host == "pinkwheelpk.com" &&
            (url.port ?? 443) == 443 && url.path == "/auth"
    }

    @objc func signIn(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard !self.pending, self.authorizedPage, let presenter = self.bridge?.viewController else {
                call.reject("Google sign-in unavailable")
                return
            }
            for key in ["GIDClientID", "GIDServerClientID"] {
                guard let value = Bundle.main.object(forInfoDictionaryKey: key) as? String,
                      value.range(of: #"^[0-9]+-[a-zA-Z0-9_-]+\.apps\.googleusercontent\.com$"#,
                                  options: .regularExpression) != nil else {
                    call.reject("Google client configuration missing")
                    return
                }
            }
            self.pending = true
            let nonce = UUID().uuidString + UUID().uuidString
            let digest = SHA256.hash(data: Data(nonce.utf8)).map { String(format: "%02x", $0) }.joined()
            GIDSignIn.sharedInstance.signIn(withPresenting: presenter, hint: nil,
                                          additionalScopes: nil, nonce: digest) { result, error in
                self.pending = false
                guard self.authorizedPage, error == nil, let token = result?.user.idToken?.tokenString else {
                    call.reject("Google sign-in did not complete")
                    return
                }
                call.resolve(["idToken": token, "nonce": nonce])
            }
        }
    }
}
