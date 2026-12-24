import { Link } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { ArrowRight, Pause, Play } from "lucide-react";
import carPortrait from "@/assets/home/women-car-ride-portrait.webp.asset.json";
import carWide from "@/assets/home/women-car-ride-wide-v2.webp.asset.json";
import farePortrait from "@/assets/home/rider-choosing-fare-portrait.webp.asset.json";
import fareWide from "@/assets/home/rider-choosing-fare-wide.webp.asset.json";
import driverPortrait from "@/assets/home/woman-driver-keys-portrait.webp.asset.json";
import driverWide from "@/assets/home/woman-driver-keys-wide.webp.asset.json";
import scootyPortrait from "@/assets/home/campus-scooty-ride-portrait.webp.asset.json";
import scootyWide from "@/assets/home/campus-scooty-ride-wide.webp.asset.json";
import { cn } from "@/lib/utils";

export const SLIDE_MS = 5000;
export const WIDE_MEDIA = "(min-aspect-ratio: 1/1)";

export const HERO_SLIDES = [
  {
    lines: ["Safe rides.", "By women.", "For women."],
    text: "Verified women drivers for safer, more comfortable everyday travel.",
    alt: "A woman driver with two women passengers smiling in the back seat",
    portrait: carPortrait.url,
    wide: carWide.url,
    wideAt: "landscape:object-[15%_40%]",
  },
  {
    lines: ["Your ride.", "Your price.", "Your choice."],
    text: "Offer your fare, then pick the driver and the Car, Scooty or Bike that suits you.",
    alt: "A woman choosing her ride on her phone as a car arrives",
    portrait: farePortrait.url,
    wide: fareWide.url,
    wideAt: "landscape:object-[85%_40%]",
  },
  {
    lines: ["Drive with confidence.", "Earn on your terms."],
    long: true,
    text: "Choose your own hours and drive only women riders.",
    alt: "A woman driver holding her car key beside her car",
    portrait: driverPortrait.url,
    wide: driverWide.url,
    wideAt: "landscape:object-[85%_40%]",
  },
  {
    lines: ["From campus to home.", "Ride with confidence."],
    long: true,
    text: "Everyday rides to class, work and back home.",
    alt: "Two women in helmets riding a pink scooty through a campus",
    portrait: scootyPortrait.url,
    wide: scootyWide.url,
    wideAt: "landscape:object-[85%_40%]",
  },
] as const;

const COUNT = HERO_SLIDES.length;

export function HeroCarousel() {
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  // Later photos are fetched only once they are current or next.
  const [loaded, setLoaded] = useState<ReadonlySet<number>>(() => new Set([0]));
  const touch = useRef<{ x: number; y: number } | null>(null);

  // Decided after mount: the server cannot read the visitor's motion setting.
  useEffect(() => {
    setPlaying(!window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  }, []);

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

  useEffect(() => {
    if (!playing) return;
    const id = setTimeout(() => setIndex((i) => (i + 1) % COUNT), SLIDE_MS);
    return () => clearTimeout(id);
  }, [playing, index]);

  const step = (by: number) => setIndex((i) => (i + by + COUNT) % COUNT);

  return (
    <section
      aria-roledescription="carousel"
      aria-label="Pink Wheel highlights"
      className="relative isolate h-svh min-h-[560px] touch-pan-y overflow-hidden bg-hero text-hero-foreground"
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
                "absolute inset-0 -z-20 size-full object-cover object-[50%_60%] transition-opacity duration-1000 ease-in-out motion-reduce:transition-none",
                s.wideAt,
                i === index ? "opacity-100" : "opacity-0",
              )}
            />
          </picture>
        ) : null,
      )}
      <div aria-hidden="true" className="hero-scrim absolute inset-0 -z-10" />

      <div className="mx-auto flex h-full max-w-6xl flex-col px-5 pb-24 pt-[calc(var(--safe-area-top)+6rem)] md:px-8 md:pb-28 md:landscape:justify-center">
        <div className="grid" aria-live={playing ? "off" : "polite"}>
          {HERO_SLIDES.map((s, i) => {
            const Heading = i === 0 ? "h1" : "p";
            return (
              <div
                key={s.portrait}
                aria-hidden={i !== index}
                className={cn(
                  "col-start-1 row-start-1 max-w-xl transition-opacity duration-700 ease-in-out motion-reduce:transition-none",
                  i === index ? "opacity-100" : "pointer-events-none opacity-0",
                )}
              >
                <Heading className={cn("font-sans font-bold leading-[1.08] tracking-tight", "long" in s ? "text-[1.75rem] sm:text-5xl lg:text-6xl" : "text-[2.5rem] sm:text-6xl lg:text-7xl")}>
                  {s.lines.map((line, n) => (
                    <span key={line} className={cn("block", n === 0 && "text-hero-pink")}>{line}</span>
                  ))}
                </Heading>
                <p className="mt-4 max-w-sm text-base font-medium text-hero-foreground/90 md:max-w-md md:text-lg">{s.text}</p>
              </div>
            );
          })}
        </div>

        <div className="mt-auto flex flex-col gap-3 sm:flex-row md:landscape:mt-10">
          <Link to="/book" className="inline-flex h-13 items-center justify-center gap-2 rounded-2xl bg-primary px-7 text-base font-semibold text-primary-foreground transition hover:bg-primary/90 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-hero-foreground">
            Book Your Ride <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
          <Link to="/auth" search={{ role: "driver" }} className="inline-flex h-13 items-center justify-center gap-2 rounded-2xl border border-hero-foreground/70 px-7 text-base font-semibold text-hero-foreground transition hover:bg-hero-foreground/10 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-hero-foreground">
            Become a Driver <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
        </div>
      </div>

      <div className="absolute inset-x-0 bottom-[max(0.75rem,env(safe-area-inset-bottom))]">
        <div className="mx-auto flex max-w-6xl items-center gap-3 px-5 md:px-8">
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
                      key={`${index}-${playing}`}
                      className={cn("block h-full origin-left rounded-full bg-hero-pink", playing && "hero-progress")}
                    />
                  )}
                </span>
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => setPlaying((p) => !p)}
            aria-label={playing ? "Pause slideshow" : "Play slideshow"}
            className="grid size-9 shrink-0 place-items-center rounded-full text-hero-foreground/80 transition hover:bg-hero-foreground/10 hover:text-hero-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-hero-foreground"
          >
            {playing ? <Pause className="size-4" aria-hidden="true" /> : <Play className="size-4" aria-hidden="true" />}
          </button>
        </div>
      </div>
    </section>
  );
}
