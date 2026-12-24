import { afterEach, describe, expect, it, vi } from "vitest";
import { detectInstalledApp } from "@/lib/installed-app";
import manifestSource from "../../public/manifest.webmanifest?raw";

function setDisplayMode(mode: string | null) {
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: mode !== null && query === `(display-mode: ${mode})` }));
}

describe("installed app vs public website", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    delete (window as { Capacitor?: unknown }).Capacitor;
  });

  it("treats a normal browser tab as the public website, even at phone width", () => {
    setDisplayMode(null);
    vi.stubGlobal("innerWidth", 375);
    expect(detectInstalledApp()).toBe(false);
  });

  it("treats the home-screen app as the installed app, even at desktop width", () => {
    setDisplayMode("standalone");
    vi.stubGlobal("innerWidth", 1440);
    expect(detectInstalledApp()).toBe(true);
  });

  it("treats the native shell as the installed app", () => {
    setDisplayMode(null);
    (window as { Capacitor?: unknown }).Capacitor = { isNativePlatform: () => true };
    expect(detectInstalledApp()).toBe(true);
  });

  it("recognizes the iPhone home-screen launch even without a display-mode match", () => {
    setDisplayMode(null);
    vi.stubGlobal("navigator", { standalone: true });
    expect(detectInstalledApp()).toBe(true);
  });

  it("opens newly installed apps on authentication without changing their identity or scope", () => {
    const manifest = JSON.parse(manifestSource);
    expect(manifest.start_url).toBe("/auth");
    expect(manifest.id).toBe("/");
    expect(manifest.scope).toBe("/");
  });
});
