import { Capacitor, registerPlugin } from "@capacitor/core";
import { lovable } from "@/integrations/lovable";
import { supabase } from "@/integrations/supabase/client";

export type SocialProvider = "apple" | "google";

interface NativeSocialAuth {
  signIn(options: { provider: SocialProvider; nonce: string }): Promise<{
    idToken: string;
    accessToken?: string;
  }>;
}

const nativeAuth = registerPlugin<NativeSocialAuth>("PinkWheelSocialAuth");

async function createNonce() {
  const raw = Array.from(crypto.getRandomValues(new Uint8Array(32)), byte =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(raw));
  const hashed = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
  return { raw, hashed };
}

export async function signInWithSocial(provider: SocialProvider, redirectUri: string): Promise<"redirected" | "signed-in"> {
  if (Capacitor.isNativePlatform() && Capacitor.getPlatform() === "ios") {
    if (!Capacitor.isPluginAvailable("PinkWheelSocialAuth")) {
      // Older TestFlight builds cannot securely authenticate inside WKWebView.
      throw new Error("Please update Pink Wheel to use Apple or Google sign-in on iPhone, or sign in with email.");
    }
    const nonce = await createNonce();
    const result = await nativeAuth.signIn({ provider, nonce: nonce.hashed });
    if (!result.idToken) throw new Error("Sign-in did not return an identity token.");
    const { data, error } = await supabase.auth.signInWithIdToken({
      provider,
      token: result.idToken,
      nonce: nonce.raw,
      ...(result.accessToken ? { access_token: result.accessToken } : {}),
    });
    if (error || !data.session) throw error ?? new Error("No signed-in session was returned.");
    return "signed-in";
  }

  if (provider === "apple") {
    // Classic Lovable Cloud supports customer-owned Apple credentials on its
    // Supabase-compatible auth backend. Do not use the deprecated shared broker.
    const { data, error } = await supabase.auth.signInWithOAuth({
      provider: "apple",
      options: { redirectTo: redirectUri },
    });
    if (error) throw error;
    if (!data.url) throw new Error("Apple sign-in did not return an authorization URL.");
    return "redirected";
  }

  // Retain the existing working managed Google web flow until the project's
  // own Google credentials are entered in Lovable's authentication settings.
  const result = await lovable.auth.signInWithOAuth("google", {
    redirect_uri: redirectUri,
    extraParams: { prompt: "select_account" },
  });
  if (result.error) throw result.error;
  if (result.redirected) return "redirected";
  const { data, error } = await supabase.auth.getSession();
  if (error || !data.session) throw error ?? new Error("No signed-in session was returned.");
  return "signed-in";
}

export function socialErrorMessage(provider: SocialProvider, error: unknown): string {
  const label = provider === "apple" ? "Apple" : "Google";
  const code = typeof error === "object" && error !== null && "code" in error ? String(error.code) : "";
  const message = typeof error === "object" && error !== null && "message" in error ? String(error.message) : "";
  if (code === "CANCELLED") return label + " sign-in was cancelled.";
  if (message.startsWith("Please update Pink Wheel")) return message;
  if (code === "NOT_CONFIGURED" || /provider.*(not supported|not enabled|disabled)|unsupported provider/i.test(message)) {
    return label + " sign-in is not available yet. Please sign in with email.";
  }
  return label + " sign-in could not be completed. Please try again or use email.";
}
