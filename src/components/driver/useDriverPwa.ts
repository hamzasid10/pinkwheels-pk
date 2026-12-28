import { useInstalledApp } from "@/lib/installed-app";
export function useDriverPwa() {
  const installed = useInstalledApp();
  return (
    installed === true &&
    !(
      window as Window & { Capacitor?: { isNativePlatform?: () => boolean } }
    ).Capacitor?.isNativePlatform?.()
  );
}
