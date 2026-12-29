import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  authorize: vi.fn(), signIn: vi.fn(), native: vi.fn(() => true),
  platform: vi.fn(() => "ios"), available: vi.fn(() => true),
}));
vi.mock("@capacitor/core", () => ({
  Capacitor: { isNativePlatform: mocks.native, getPlatform: mocks.platform, isPluginAvailable: mocks.available },
  registerPlugin: () => ({ authorize: mocks.authorize }),
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { auth: { signInWithIdToken: mocks.signIn } } }));

import { isGoogleSignInCancelled, isNativeGoogleSignInAvailable, signInWithGoogle } from "./google-sign-in";

describe("native Google sign-in", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.native.mockReturnValue(true);
    mocks.platform.mockReturnValue("ios");
    mocks.available.mockReturnValue(true);
    mocks.authorize.mockResolvedValue({ identityToken: "id-token", accessToken: "access-token" });
    mocks.signIn.mockResolvedValue({ data: { session: {}, user: {} }, error: null });
  });
  it("exchanges Google tokens for a Supabase session", async () => {
    await signInWithGoogle();
    expect(mocks.signIn).toHaveBeenCalledWith({ provider: "google", token: "id-token", access_token: "access-token" });
  });
  it("propagates rejected Supabase credentials", async () => {
    mocks.signIn.mockResolvedValue({ data: { session: null, user: null }, error: new Error("rejected") });
    await expect(signInWithGoogle()).rejects.toThrow("rejected");
  });
  it("does not invoke the bridge when it is unavailable", async () => {
    mocks.available.mockReturnValue(false);
    expect(isNativeGoogleSignInAvailable()).toBe(false);
    await expect(signInWithGoogle()).rejects.toThrow("Update");
    expect(mocks.authorize).not.toHaveBeenCalled();
  });
  it("recognizes cancellation without calling Supabase", async () => {
    const cancelled = { code: "CANCELLED" };
    mocks.authorize.mockRejectedValue(cancelled);
    await expect(signInWithGoogle()).rejects.toEqual(cancelled);
    expect(isGoogleSignInCancelled(cancelled)).toBe(true);
    expect(mocks.signIn).not.toHaveBeenCalled();
  });
});
