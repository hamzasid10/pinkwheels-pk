import { Capacitor, registerPlugin } from "@capacitor/core";
import { supabase } from "@/integrations/supabase/client";

interface AppleAuthorization {
  identityToken: string;
  nonce: string;
  fullName?: string;
}

interface AppleSignInPlugin {
  authorize(): Promise<AppleAuthorization>;
}

const apple = registerPlugin<AppleSignInPlugin>("PinkWheelAppleSignIn");

/** The website must continue working in ordinary browsers and older native builds. */
export function isNativeAppleSignInAvailable(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === "ios" &&
    Capacitor.isPluginAvailable("PinkWheelAppleSignIn");
}

export function isAppleSignInCancelled(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "CANCELLED";
}

/** Returns a Supabase session only after Supabase validates Apple's token and nonce. */
export async function signInWithApple(): Promise<void> {
  if (!isNativeAppleSignInAvailable()) throw new Error("Apple sign-in is unavailable on this device.");
  const { identityToken, nonce, fullName } = await apple.authorize();
  if (!identityToken || !nonce) throw new Error("Apple returned an incomplete sign-in response.");

  const { data, error } = await supabase.auth.signInWithIdToken({
    provider: "apple",
    token: identityToken,
    nonce,
  });
  if (error) throw error;
  if (!data.session || !data.user) throw new Error("Could not establish a Pink Wheel session.");

  // Apple generally supplies a name only on the first authorization. The native side
  // keeps it in the Keychain if a network failure requires another attempt. Never
  // overwrite a name the user has already chosen. These writes are best effort.
  const name = fullName?.trim().slice(0, 100);
  if (!name) return;
  try {
    const existingName = data.user.user_metadata?.["full_name"];
    if (typeof existingName !== "string" || !existingName.trim()) {
      await supabase.auth.updateUser({ data: { full_name: name } });
    }
  } catch {
    // The user can edit their profile later; don't lose a successful sign-in.
  }
  try {
    await supabase.from("profiles").update({ full_name: name })
      .eq("id", data.user.id).eq("full_name", "");
  } catch {
    // Profile setup can be retried without reauthorizing Apple.
  }
}
