type GoogleBridge = {
  signIn(): Promise<{ idToken: string; nonce: string }>;
};
type NativeWindow = Window & {
  Capacitor?: {
    getPlatform?: () => string;
    Plugins?: { PinkWheelGoogle?: GoogleBridge };
  };
};

export async function signInOnIOS(
  exchange: (input: {
    provider: "google";
    token: string;
    nonce: string;
  }) => Promise<{ data: { session: unknown }; error: unknown }>,
) {
  const cap = (window as NativeWindow).Capacitor;
  if (cap?.getPlatform?.() !== "ios") return "web";
  const plugin = cap.Plugins?.PinkWheelGoogle;
  if (!plugin) return "update";
  const { idToken, nonce } = await plugin.signIn();
  if (!idToken || !nonce) throw new Error("Incomplete Google response");
  const { data, error } = await exchange({ provider: "google", token: idToken, nonce });
  if (error || !data.session) throw new Error("Google session unavailable");
  return "signed-in";
}
