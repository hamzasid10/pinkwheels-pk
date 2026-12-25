import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { webcrypto } from "node:crypto";

const mocks = vi.hoisted(() => ({
  native: false,
  platform: "web",
  plugin: false,
  signIn: vi.fn(),
  idToken: vi.fn(),
  oauth: vi.fn(),
  lovable: vi.fn(),
  session: vi.fn(),
}));

vi.mock("@capacitor/core", () => ({
  Capacitor: {
    isNativePlatform: () => mocks.native,
    getPlatform: () => mocks.platform,
    isPluginAvailable: () => mocks.plugin,
  },
  registerPlugin: () => ({ signIn: mocks.signIn }),
}));
vi.mock("@/integrations/lovable", () => ({
  lovable: { auth: { signInWithOAuth: mocks.lovable } },
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { auth: { signInWithIdToken: mocks.idToken, signInWithOAuth: mocks.oauth, getSession: mocks.session } },
}));

import { signInWithSocial, socialErrorMessage } from "@/lib/social-auth";

const callback = "https://pinkwheelpk.com/auth?next=%2Fbook";

describe("social sign-in", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubGlobal("crypto", webcrypto);
    mocks.native = false;
    mocks.platform = "web";
    mocks.plugin = false;
  });

  afterEach(() => vi.unstubAllGlobals());

  it("preserves the web Google redirect and account selector", async () => {
    mocks.lovable.mockResolvedValue({ redirected: true });
    await expect(signInWithSocial("google", callback)).resolves.toBe("redirected");
    expect(mocks.lovable).toHaveBeenCalledWith("google", {
      redirect_uri: callback, extraParams: { prompt: "select_account" },
    });
  });

  it("uses the configured Apple provider and correct callback on web", async () => {
    mocks.oauth.mockResolvedValue({ data: { url: "https://appleid.apple.com/auth/authorize" }, error: null });
    await expect(signInWithSocial("apple", callback)).resolves.toBe("redirected");
    expect(mocks.oauth).toHaveBeenCalledWith({ provider: "apple", options: { redirectTo: callback } });
  });

  it("never launches embedded OAuth on an older iOS build", async () => {
    mocks.native = true;
    mocks.platform = "ios";
    await expect(signInWithSocial("google", callback)).rejects.toThrow("Please update Pink Wheel");
    expect(mocks.lovable).not.toHaveBeenCalled();
    expect(mocks.oauth).not.toHaveBeenCalled();
  });

  it("exchanges a native ID token and a matching per-attempt nonce", async () => {
    mocks.native = true;
    mocks.platform = "ios";
    mocks.plugin = true;
    mocks.signIn.mockResolvedValue({ idToken: "test-id-token" });
    mocks.idToken.mockResolvedValue({ data: { session: {} }, error: null });
    await expect(signInWithSocial("apple", callback)).resolves.toBe("signed-in");
    const nativeRequest = mocks.signIn.mock.calls[0][0];
    const exchange = mocks.idToken.mock.calls[0][0];
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(exchange.nonce));
    const expected = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
    expect(nativeRequest).toEqual({ provider: "apple", nonce: expected });
    expect(exchange).toMatchObject({ provider: "apple", token: "test-id-token" });
  });

  it("requires an actual session before reporting success", async () => {
    mocks.lovable.mockResolvedValue({ redirected: false });
    mocks.session.mockResolvedValue({ data: { session: null }, error: null });
    await expect(signInWithSocial("google", callback)).rejects.toThrow("No signed-in session");
  });

  it("maps provider configuration and cancellation failures without exposing raw data", () => {
    expect(socialErrorMessage("apple", { code: "CANCELLED" })).toBe("Apple sign-in was cancelled.");
    expect(socialErrorMessage("apple", new Error("provider 'apple' is not supported"))).toContain("not available yet");
  });
});
