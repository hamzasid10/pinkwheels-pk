import { useEffect, useState } from "react";

type InstallWindow = Window & {
  Capacitor?: { isNativePlatform?: () => boolean };
};

/** True inside the home-screen app or the native shell, whatever the screen size. */
export function detectInstalledApp(): boolean {
  if (typeof window === "undefined") return false;
  const w = window as InstallWindow;
  if (w.Capacitor?.isNativePlatform?.()) return true;
  if ((navigator as Navigator & { standalone?: boolean }).standalone === true) return true;
  return ["standalone", "fullscreen", "minimal-ui"].some((m) => window.matchMedia(`(display-mode: ${m})`).matches);
}

/** null until the browser has been checked, so the server render stays the public website. */
export function useInstalledApp(): boolean | null {
  const [installed, setInstalled] = useState<boolean | null>(null);
  useEffect(() => setInstalled(detectInstalledApp()), []);
  return installed;
}
