import { afterEach, it, expect, vi } from "vitest";
import { signInOnIOS } from "@/lib/ios-google";

afterEach(() => vi.unstubAllGlobals());

it("keeps Safari and Home Screen on their current flow", async () => {
  const exchange = vi.fn();
  expect(await signInOnIOS(exchange)).toBe("web");
  expect(exchange).not.toHaveBeenCalled();
});

it("keeps iOS builds without the plugin inside the app", async () => {
  vi.stubGlobal("Capacitor", { getPlatform: () => "ios" });
  expect(await signInOnIOS(vi.fn())).toBe("update");
});

function install(signIn: () => Promise<unknown>) {
  vi.stubGlobal("Capacitor", {
    getPlatform: () => "ios",
    Plugins: { PinkWheelGoogle: { signIn } },
  });
}

it("requires a Supabase session before continuing", async () => {
  install(async () => ({ idToken: "sample", nonce: "test" }));
  const exchange = vi.fn().mockResolvedValue({ data: { session: {} }, error: null });
  expect(await signInOnIOS(exchange)).toBe("signed-in");
  expect(exchange).toHaveBeenCalledWith({ provider: "google", token: "sample", nonce: "test" });
  exchange.mockResolvedValue({ data: { session: null }, error: null });
  await expect(signInOnIOS(exchange)).rejects.toThrow();
});

it("does not exchange a cancelled login", async () => {
  install(async () => {
    throw new Error("cancelled");
  });
  const exchange = vi.fn();
  await expect(signInOnIOS(exchange)).rejects.toThrow();
  expect(exchange).not.toHaveBeenCalled();
});
