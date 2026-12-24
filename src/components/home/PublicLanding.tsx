import { Link } from "@tanstack/react-router";
import {
  BadgeCheck, Bike, Car, Flag, Headphones, KeyRound, Mail, Phone, Radio, Share2, ShieldAlert, ShieldCheck, Sparkles, Users,
} from "lucide-react";
import { MobileMenu } from "@/components/MobileMenu";
import { InfoFooter } from "@/components/InfoPage";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { SITE } from "@/lib/site";
import { GetAppButton } from "./GetAppButton";
import { HeroCarousel } from "./HeroCarousel";
import { OpenWheelLogo } from "./OpenWheelLogo";

const safety = [
  { icon: ShieldCheck, t: "Female-only verified drivers" },
  { icon: Users, t: "Female-only riders" },
  { icon: ShieldAlert, t: "SOS emergency button" },
  { icon: Share2, t: "Share trip" },
  { icon: Phone, t: "Emergency contact" },
  { icon: BadgeCheck, t: "Driver verification" },
  { icon: KeyRound, t: "Trip PIN" },
  { icon: Radio, t: "Live ride status" },
  { icon: Flag, t: "Report driver / rider" },
  { icon: Headphones, t: "24/7 support" },
];
const vehicles = [
  { icon: Car, t: "Car", d: "Comfort for up to 4. From Rs 250." },
  { icon: Sparkles, t: "Scooty", d: "Light, nimble city rides. From Rs 120." },
  { icon: Bike, t: "Bike", d: "Fastest through traffic. From Rs 100." },
];
const faqs = [
  { q: "Is Pink Wheel only for women?", a: "Yes. Both riders and drivers on Pink Wheel are women, verified at signup." },
  { q: "How are drivers verified?", a: "Drivers upload their CNIC, driving licence, vehicle documents and a profile photo. Our team reviews every application before approval." },
  { q: "What is a Trip PIN?", a: "A 4-digit code shown to you after booking. Your driver must enter it to start the ride, so you know it's the right car." },
  { q: "What happens if I press SOS?", a: "Our safety team is alerted immediately with your ride details, and you can call emergency services in one tap." },
  { q: "Which cities do you serve?", a: "We're launching city by city. Book a ride to check availability in your area." },
];

const h2 = "font-sans text-3xl font-semibold tracking-tight sm:text-4xl";

/** The public pinkwheelpk.com homepage shown in a browser, on any screen size. */
export function PublicLanding() {
  return (
    <div className="min-h-screen font-sans">
      <header className="absolute inset-x-0 top-0 z-30 pt-(--safe-area-top) text-hero-foreground">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-5 py-4 md:px-8">
          <Link to="/" aria-label="Pink Wheel home" className="min-w-0 rounded-full focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-hero-foreground">
            <OpenWheelLogo />
          </Link>
          <div className="flex shrink-0 items-center gap-1.5">
            <GetAppButton className="border-hero-foreground/70 text-hero-foreground hover:bg-hero-foreground/10" />
            <MobileMenu className="-mr-2 text-hero-foreground hover:bg-hero-foreground/10 md:grid" />
          </div>
        </div>
      </header>

      <main>
        <HeroCarousel />

        <section id="safety" className="mx-auto max-w-6xl px-5 py-16 md:px-8 md:py-24">
          <h2 className={h2}>Safety is the whole point.</h2>
          <ul className="mt-10 grid grid-cols-2 gap-x-6 gap-y-6 sm:grid-cols-3 lg:grid-cols-5">
            {safety.map((s) => (
              <li key={s.t} className="flex items-start gap-3 text-sm font-medium leading-snug">
                <s.icon className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden="true" /> {s.t}
              </li>
            ))}
          </ul>
        </section>

        <section id="vehicles" className="bg-secondary">
          <div className="mx-auto max-w-6xl px-5 py-16 md:px-8 md:py-24">
            <h2 className={h2}>Choose the ride that fits your day.</h2>
            <div className="mt-10 grid gap-8 sm:grid-cols-3">
              {vehicles.map((v) => (
                <div key={v.t}>
                  <v.icon className="size-7 text-primary" aria-hidden="true" />
                  <h3 className="mt-3 font-sans text-xl font-semibold">{v.t}</h3>
                  <p className="mt-1 text-sm text-muted-foreground">{v.d}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section id="faq" className="mx-auto max-w-6xl px-5 py-16 md:px-8 md:py-24">
          <h2 className={h2}>Questions, answered.</h2>
          <Accordion type="single" collapsible className="mt-6 max-w-2xl">
            {faqs.map((f) => (
              <AccordionItem key={f.q} value={f.q}>
                <AccordionTrigger className="text-left text-base font-semibold">{f.q}</AccordionTrigger>
                <AccordionContent className="text-muted-foreground">{f.a}</AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
        </section>
      </main>

      <footer id="contact" className="border-t bg-secondary">
        <div className="mx-auto grid max-w-6xl gap-8 px-5 py-12 sm:grid-cols-3 md:px-8">
          <OpenWheelLogo className="text-foreground" markClassName="text-primary" />
          <div className="text-sm">
            <p className="font-semibold">Contact</p>
            <a href={`mailto:${SITE.supportEmail}`} className="mt-2 flex items-center gap-2 text-muted-foreground hover:text-primary"><Mail className="size-4" aria-hidden="true" /> {SITE.supportEmail}</a>
            <a href={`tel:${SITE.supportPhoneTel}`} className="mt-1 flex items-center gap-2 text-muted-foreground hover:text-primary"><Phone className="size-4" aria-hidden="true" /> {SITE.supportPhone}</a>
          </div>
          <div className="text-sm">
            <p className="font-semibold">24/7 Safety line</p>
            <p className="mt-2 text-muted-foreground">Always here, day or night.</p>
          </div>
        </div>
        <InfoFooter />
        <div className="pb-8" />
      </footer>
    </div>
  );
}
