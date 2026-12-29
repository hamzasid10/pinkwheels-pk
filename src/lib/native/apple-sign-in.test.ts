import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
  const authorize = vi.fn();
  const signIn = vi.fn();
  const updateUser = vi.fn();
  const lastEq = vi.fn();
  const firstEq = vi.fn(() => ({ eq: lastEq }));
  const update = vi.fn(() => ({ eq: firstEq }));
  const from = vi.fn(() => ({ update }));
  const native = vi.fn(() => true);
  const platform = vi.fn(() => "ios");
  const available = vi.fn(() => true);
  return { authorize, signIn, updateUser, lastEq, firstEq, update, from, native, platform, available };
});

vi.mock("@capacitor/core", () => ({
  Capacitor: { isNativePlatform: mocks.native, getPlatform: mocks.platform, isPluginAvailable: mocks.available },
  registerPlugin: () => ({ authorize: mocks.authorize }),
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { auth: { signInWithIdToken: mocks.signIn, updateUser: mocks.updateUser }, from: mocks.from },
}));

import { isAppleSignInCancelled, isNativeAppleSignInAvailable, signInWithApple } from "./apple-sign-in";

describe("native Apple sign-in", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.native.mockReturnValue(true);
    mocks.platform.mockReturnValue("ios");
    mocks.available.mockReturnValue(true);
    mocks.authorize.mockResolvedValue({ identityToken: "test-token", nonce: "test-nonce", fullName: "Sample Rider" });
    mocks.signIn.mockResolvedValue({ data: { session: {}, user: { id: "user-1", user_metadata: {} } }, error: null });
    mocks.updateUser.mockResolvedValue({ error: null });
    mocks.lastEq.mockResolvedValue({ error: null });
  });

  it("exchanges the Apple token with its raw nonce before updating an empty profile", async () => {
    await signInWithApple();
    expect(mocks.signIn).toHaveBeenCalledWith({ provider: "apple", token: "test-token", nonce: "test-nonce" });
    expect(mocks.updateUser).toHaveBeenCalledWith({ data: { full_name: "Sample Rider" } });
    expect(mocks.from).toHaveBeenCalledWith("profiles");
    expect(mocks.firstEq).toHaveBeenCalledWith("id", "user-1");
    expect(mocks.lastEq).toHaveBeenCalledWith("full_name", "");
  });

  it("does not overwrite an existing auth name", async () => {
    mocks.signIn.mockResolvedValue({ data: { session: {}, user: { id: "user-1", user_metadata: { full_name: "Existing" } } }, error: null });
    await signInWithApple();
    expect(mocks.updateUser).not.toHaveBeenCalled();
  });

  it("never updates a profile when Supabase rejects the token", async () => {
    mocks.signIn.mockResolvedValue({ data: { session: null, user: null }, error: new Error("rejected") });
    await expect(signInWithApple()).rejects.toThrow("rejected");
    expect(mocks.updateUser).not.toHaveBeenCalled();
    expect(mocks.from).not.toHaveBeenCalled();
  });

  it("does not attempt native sign-in in a browser or on older app builds", async () => {
    mocks.native.mockReturnValue(false);
    expect(isNativeAppleSignInAvailable()).toBe(false);
    await expect(signInWithApple()).rejects.toThrow("unavailable");
    expect(mocks.authorize).not.toHaveBeenCalled();
  });

  it("recognizes cancellation without calling Supabase", async () => {
    const cancelled = { code: "CANCELLED" };
    mocks.authorize.mockRejectedValue(cancelled);
    await expect(signInWithApple()).rejects.toEqual(cancelled);
    expect(isAppleSignInCancelled(cancelled)).toBe(true);
    expect(mocks.signIn).not.toHaveBeenCalled();
  });
});
