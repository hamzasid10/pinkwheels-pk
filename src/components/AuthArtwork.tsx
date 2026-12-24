import lahoreMap from "@/assets/lahore-auth-map.webp.asset.json";
import openWheelLogo from "@/assets/pink-wheel-open-wheel.jpeg.asset.json";

/** Decorative Lahore header used only by the mobile authentication screens. */
export function AuthArtwork() {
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
      <img
        src={openWheelLogo.url}
        alt="Pink Wheel"
        width={856}
        height={278}
        loading="eager"
        className="relative z-10 mx-auto mt-7 h-12 w-auto mix-blend-multiply"
      />
    </div>
  );
}
