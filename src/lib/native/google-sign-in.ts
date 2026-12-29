import { Capacitor, registerPlugin } from "@capacitor/core";
import { supabase } from "@/integrations/supabase/client";

interface GoogleSignInPlugin {
  authorize(): Promise<{ identityToken: string; accessToken: string }>;
}

const google = registerPlugin<GoogleSignInPlugin>("PinkWheelGoogleSignIn");

export function isNativeIOS(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === "ios";
}

export function isNativeGoogleSignInAvailable(): boolean {
  return isNativeIOS() && Capacitor.isPluginAvailable("PinkWheelGoogleSignIn");
}

export function isGoogleSignInCancelled(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "CANCELLED";
}

export async function signInWithGoogle(): Promise<void> {
  if (!isNativeGoogleSignInAvailable()) throw new Error("Update the app to use Google sign-in.");
  const { identityToken, accessToken } = await google.authorize();
  if (!identityToken || !accessToken) throw new Error("Google returned an incomplete sign-in response.");
  const { data, error } = await supabase.auth.signInWithIdToken({ provider: "google", token: identityToken, access_token: accessToken });
  if (error) throw error;
  if (!data.session || !data.user) throw new Error("Could not establish a Pink Wheel session.");
}
