import { Link } from "@tanstack/react-router";
import { DriverPhoto, LandingSections } from "@/components/AppLanding";
import { GetAppButton } from "./GetAppButton";
import { HeroCarousel } from "./HeroCarousel";
import { OpenWheelLogo } from "./OpenWheelLogo";

/** The public pinkwheelpk.com homepage shown in a browser, on any screen size. */
export function PublicLanding() {
  return (
    <div className="min-h-screen">
      <header className="absolute inset-x-0 top-0 z-30 pt-(--safe-area-top) text-hero-foreground">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-5 py-4">
          <Link to="/" aria-label="Pink Wheel home" className="min-w-0 rounded-full focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-hero-foreground">
            <OpenWheelLogo />
          </Link>
          <GetAppButton className="shrink-0 border-hero-foreground/70 text-hero-foreground hover:bg-hero-foreground/10" />
        </div>
      </header>

      <main>
        {/* Only the carousel is full-screen; everything after it scrolls normally. */}
        <HeroCarousel />
        <div className="mx-auto max-w-6xl px-5 pb-6 pt-6 md:pt-12">
          <DriverPhoto className="md:mx-auto md:max-w-2xl" />
        </div>
        <LandingSections footerLogo={<OpenWheelLogo className="text-foreground" markClassName="text-primary" />} />
      </main>
    </div>
  );
}
