import Capacitor

/// Registers the app-specific native integrations before the web app loads.
final class PinkWheelBridgeViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        super.capacitorDidLoad()
        bridge?.registerPluginInstance(PinkWheelAppleSignInPlugin())
        bridge?.registerPluginInstance(PinkWheelGoogleSignInPlugin())
    }
}
