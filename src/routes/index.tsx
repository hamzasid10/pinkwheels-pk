import { createFileRoute } from "@tanstack/react-router";
import { AppLanding } from "@/components/AppLanding";
import { HERO_SLIDES, WIDE_MEDIA } from "@/components/home/HeroCarousel";
import { PublicLanding } from "@/components/home/PublicLanding";
import { useInstalledApp } from "@/lib/installed-app";

const firstSlide = HERO_SLIDES[0];

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Pink Wheel — Safe Rides. By Women. For Women." },
      { name: "description", content: "Pink Wheel connects women riders with verified women drivers. Book a car, scooty or bike safely." },
      { property: "og:title", content: "Pink Wheel — Safe Rides. By Women. For Women." },
      { property: "og:description", content: "Women Moving Women. Verified female drivers, SOS, trip PIN and live ride status." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
    links: [
      // Preload only the first slide, in the shape this screen will show.
      { rel: "preload", as: "image", href: firstSlide.wide, media: WIDE_MEDIA, fetchPriority: "high" },
      { rel: "preload", as: "image", href: firstSlide.portrait, media: `not all and ${WIDE_MEDIA}`, fetchPriority: "high" },
    ],
  }),
  component: Home,
});

// The installed app keeps its own home screen; browsers get the public website.
// The split is by how the app was opened (see the pre-paint script in __root), never by screen width.
function Home() {
  const installed = useInstalledApp();
  if (installed) return <AppLanding />;
  return (
    <div className="public-site">
      <PublicLanding />
    </div>
  );
}
