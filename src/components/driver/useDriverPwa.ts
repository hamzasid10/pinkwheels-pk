import { useInstalledApp } from "@/lib/installed-app";

type DriverWindow = Window & {
  Capacitor?: { isNativePlatform?: () => boolean; getPlatform?: () => string };
};

/** Share the installed web driver screens with the iOS shell only. */
export function useDriverPwa() {
  const installed = useInstalledApp();
  if (!installed) return false;
  const bridge = (window as DriverWindow).Capacitor;
  return !bridge?.isNativePlatform?.() || bridge.getPlatform?.() === "ios";
}
