import lahoreMap from "@/assets/lahore-auth-map.webp.asset.json";
import { OpenWheelLogo } from "@/components/home/OpenWheelLogo";

/** Decorative Lahore header used only by the mobile authentication screens. */
export function AuthArtwork({ showLogo = true }: { showLogo?: boolean }) {
  return (
    <div className="relative h-[220px] overflow-hidden bg-secondary pt-[env(safe-area-inset-top)]">
      <img
        src={lahoreMap.url}
        alt=""
        aria-hidden="true"
        width={1200}
        height={675}
        loading="eager"
        fetchPriority="high"
        className="absolute inset-0 h-full w-full object-cover object-center dark:opacity-40"
      />
      {showLogo && <div className="relative z-10 mt-7 flex justify-center">
        <OpenWheelLogo className="font-serif text-3xl font-semibold text-foreground" />
      </div>}
    </div>
  );
}
