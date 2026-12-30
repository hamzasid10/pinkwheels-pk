import { GetAppButton } from "./GetAppButton";
import { useEffect, useRef, useState } from "react";
import carPortrait from "@/assets/home/women-car-ride-portrait.webp.asset.json";
import carWide from "@/assets/home/women-car-ride-wide-v2.webp.asset.json";
import farePortrait from "@/assets/home/rider-choosing-fare-portrait.webp.asset.json";
import fareWide from "@/assets/home/rider-choosing-fare-wide.webp.asset.json";
import driverPortrait from "@/assets/home/woman-driver-keys-portrait.webp.asset.json";
import driverWide from "@/assets/home/woman-driver-keys-wide.webp.asset.json";
import scootyPortrait from "@/assets/home/campus-scooty-ride-portrait.webp.asset.json";
import scootyWide from "@/assets/home/campus-scooty-ride-wide.webp.asset.json";
import { cn } from "@/lib/utils";

export const SLIDE_MS = 1500;
export const WIDE_MEDIA = "(min-aspect-ratio: 1/1)";

export const HERO_SLIDES = [
  {
    lines: ["Safe rides.", "By women.", "For women."],
    alt: "A woman driver with two women passengers smiling in the back seat",
    portrait: carPortrait.url,
    wide: carWide.url,
    wideAt: "landscape:object-[15%_40%]",
  },
  {
    lines: ["Your ride.", "Your price.", "Your choice."],
    alt: "A woman choosing her ride on her phone as a car arrives",
    portrait: farePortrait.url,
    wide: fareWide.url,
    wideAt: "landscape:object-[85%_40%]",
  },
  {
    lines: ["Drive with\nconfidence.", "Earn on\nyour terms."],
    alt: "A woman driver holding her car key beside her car",
    portrait: driverPortrait.url,
    wide: driverWide.url,
    wideAt: "landscape:object-[85%_40%]",
  },
  {
    lines: ["From campus\nto home.", "Ride with\nconfidence."],
    alt: "Two women in helmets riding a pink scooty through a campus",
    portrait: scootyPortrait.url,
    wide: scootyWide.url,
    wideAt: "landscape:object-[85%_40%]",
  },
] as const;

const COUNT = HERO_SLIDES.length;

export function HeroCarousel() {
  const [index, setIndex] = useState(0);
  // Later photos are fetched only once they are current or next.
  const [loaded, setLoaded] = useState<ReadonlySet<number>>(() => new Set([0]));
  const touch = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    setLoaded((prev) => {
      const next = (index + 1) % COUNT;
      if (prev.has(index) && prev.has(next)) return prev;
      return new Set([...prev, index, next]);
    });
  }, [index]);

  // The remaining photos follow a few seconds after the first one is on screen.
  useEffect(() => {
    const id = setTimeout(() => setLoaded(new Set(HERO_SLIDES.map((_, i) => i))), 3000);
    return () => clearTimeout(id);
  }, []);

  // Starts on load and restarts from the shown slide after every swipe or tap.
  useEffect(() => {
    const id = setTimeout(() => setIndex((i) => (i + 1) % COUNT), SLIDE_MS);
    return () => clearTimeout(id);
  }, [index]);

  const step = (by: number) => setIndex((i) => (i + by + COUNT) % COUNT);

  return (
    <section
      aria-roledescription="carousel"
      aria-label="Pink Wheel highlights"
      className="relative isolate min-h-dvh touch-pan-y overflow-hidden bg-hero text-hero-foreground"
      onTouchStart={(e) => {
        const t = e.touches[0];
        touch.current = t ? { x: t.clientX, y: t.clientY } : null;
      }}
      onTouchEnd={(e) => {
        const start = touch.current;
        const t = e.changedTouches[0];
        touch.current = null;
        if (!start || !t) return;
        const dx = t.clientX - start.x;
        const dy = t.clientY - start.y;
        if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.5) step(dx < 0 ? 1 : -1);
      }}
    >
      {HERO_SLIDES.map((s, i) =>
        loaded.has(i) ? (
          <picture key={s.portrait}>
            <source media={WIDE_MEDIA} srcSet={s.wide} />
            <img
              src={s.portrait}
              alt={i === index ? s.alt : ""}
              width={1080}
              height={1920}
              fetchPriority={i === 0 ? "high" : "low"}
              decoding={i === 0 ? "sync" : "async"}
              draggable={false}
              className={cn(
                "absolute inset-0 -z-20 size-full object-cover object-[50%_60%] transition-opacity duration-[100ms] ease-in-out",
                s.wideAt,
                i === index ? "opacity-100" : "opacity-0",
              )}
            />
          </picture>
        ) : null,
      )}
      <div aria-hidden="true" className="hero-scrim absolute inset-0 -z-10" />

      <div className="mx-auto flex max-w-6xl flex-col px-5 pb-16 pt-[calc(var(--safe-area-top)+6.625rem)]">
        <div className="grid text-[clamp(34px,9.6vw,48px)] md:text-[clamp(48px,min(5.5vw,10dvh),84px)] [@media(max-height:480px)]:text-[32px]">
          {/* Four shorter lines at 75% match three full-size lines, keeping the CTA stationary. */}
          {HERO_SLIDES.map((s, i) => {
            const Heading = i === 0 ? "h1" : "p";
            return (
              <div
                key={s.portrait}
                aria-hidden={i !== index}
                className={cn(
                  "col-start-1 row-start-1 min-w-0 max-w-[8.5em] text-left transition-opacity duration-[100ms] ease-in-out",
                  i === index ? "opacity-100" : "pointer-events-none opacity-0",
                )}
              >
                <Heading className={cn("font-sans font-[650] tracking-tight", s.lines.length === 2 && "text-[0.75em] whitespace-pre-line", "leading-[1.05]")}>
                  {s.lines.map((line, n) => (
                    <span key={line} className={cn("block", n === 0 && "text-hero-pink")}>{line}</span>
                  ))}
                </Heading>
              </div>
            );
          })}
        </div>
        <GetAppButton
          label="Download App"
          className="mt-6 h-12 self-start rounded-2xl border-0 bg-hero-pink px-6 text-base text-hero hover:brightness-105 focus-visible:ring-hero-foreground md:mt-8 md:h-14 md:px-8 md:text-lg"
        />
      </div>

      <div className="absolute inset-x-0 bottom-[max(0.75rem,env(safe-area-inset-bottom))]">
        <div className="mx-auto flex max-w-6xl items-center px-5">
          <div className="flex flex-1 gap-2">
            {HERO_SLIDES.map((s, i) => (
              <button
                key={s.portrait}
                type="button"
                aria-label={`Show slide ${i + 1} of ${COUNT}`}
                aria-current={i === index}
                onClick={() => setIndex(i)}
                className="group flex-1 py-3 focus-visible:outline-hidden"
              >
                <span className="block h-0.5 overflow-hidden rounded-full bg-hero-foreground/35 group-focus-visible:ring-2 group-focus-visible:ring-hero-foreground">
                  {i === index && (
                    <span
                      className="hero-progress block h-full origin-left rounded-full bg-hero-pink"
                    />
                  )}
                </span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
