import { LatestStories } from "./BlogCards";
import { useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  ArrowUpRight, BadgeCheck, Car, Clock, HeartHandshake, KeyRound, Mail, MapPin, Phone, Share2,
  ShieldAlert, ShieldCheck, UserCheck, Users, Wallet, Radio, Flag, Headphones,
} from "lucide-react";
import { InfoFooter } from "@/components/InfoPage";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { OpenWheelLogo } from "./OpenWheelLogo";
import driver from "@/assets/home/woman-driver-keys-portrait.webp.asset.json";
import hero from "@/assets/hero.jpg";
import car from "@/assets/ride-car.png";
import scooty from "@/assets/ride-scooty.png";
import bike from "@/assets/ride-bike.png";
import "./journey.css";

const why = [
  { icon: Users, t: "Women only", d: "Every driver and every rider is a woman." },
  { icon: BadgeCheck, t: "Verified drivers", d: "CNIC, licence and vehicle checked by our team." },
  { icon: Wallet, t: "Fair prices", d: "See the estimated fare before you book." },
  { icon: HeartHandshake, t: "Community", d: "Built to create safe income for women drivers." },
];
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

const faqs = [
  { q: "How do I book a ride with a female driver in Lahore?", a: "Choose Book a Ride, enter your pickup and destination, then select a car, scooty or bike. Check the fare and driver details in the app before your trip." },
  { q: "Can I share a ride to work or university?", a: "Yes. In Pink Pool, look for a woman driver whose route and departure time match your commute. If you’re driving, use Offer My Route to list your available seats." },
  { q: "Is Pink Wheel only for women?", a: "Yes. Both riders and drivers on Pink Wheel are women, verified at signup." },
  { q: "How are drivers verified?", a: "Drivers upload their CNIC, driving licence, vehicle documents and a profile photo. Our team reviews every application before approval." },
  { q: "What is a Trip PIN?", a: "A 4-digit code shown to you after booking. Your driver must enter it to start the ride, so you know it's the right car." },
  { q: "What happens if I press SOS?", a: "Our safety team is alerted immediately with your ride details, and you can call emergency services in one tap." },
  { q: "Which cities do you serve?", a: "We're launching city by city. Book a ride to check availability in your area." },
];


const choices = [
  { to: "/blog/book-a-ride", icon: Car, title: "Book a Ride", copy: "See how to book a private ride with a woman driver." },
  { to: "/blog/pink-pool", icon: Users, title: "Pink Pool", copy: "Learn how to find a shared ride and request a seat." },
  { to: "/blog/offer-my-route", icon: MapPin, title: "Offer My Route", copy: "Learn how to offer empty seats on your journey." },
] as const;
const steps = [
  { icon: MapPin, title: "Where to?", copy: "Set your pickup and destination, then choose your ride." },
  { icon: UserCheck, title: "Meet your driver", copy: "Check your driver’s details and the fare before you go." },
  { icon: KeyRound, title: "Start with your PIN", copy: "Share your Trip PIN with your driver and follow your journey live." },
];
const vehicles = [
  { name: "Car", image: car, price: 250, copy: "Space for up to four, with room for your bags." },
  { name: "Scooty", image: scooty, price: 120, copy: "A light ride for short trips around town." },
  { name: "Bike", image: bike, price: 100, copy: "A quick way through busy city streets." },
] as const;

export function WebJourney() {
  const root = useRef<HTMLDivElement>(null);
  const [index, select] = useState(0);
  const ride = vehicles[index] ?? vehicles[0];
  useEffect(() => {
    if (!root.current || !("IntersectionObserver" in window)) return;
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) if (entry.isIntersecting) {
        entry.target.classList.add("pw-seen");
        observer.unobserve(entry.target);
      }
    }, { rootMargin: "0px 0px -5% 0px" });
    root.current.querySelectorAll("[data-arrive]").forEach(el => observer.observe(el));
    return () => observer.disconnect();
  }, []);

  return <div ref={root} className="pw-journey">
    <section className="pw-wrap pw-intro" data-arrive="">
      <div>
        <h2>Going Your Way?<br/><em>Share the Ride.</em></h2>
        <p className="mt-4 max-w-lg text-base leading-relaxed text-[#675560]">Pink Wheel is a women-only ride app in Lahore. Book a car, scooty or bike with a verified female driver, or share a ride with other women.</p>
        <div className="pw-links">
          {choices.map(c => <Link key={c.to} to={c.to} aria-label={c.title + " — read the guide"}>
            <span className="pw-symbol"><c.icon size={22}/></span>
            <span><strong>{c.title}</strong><small>{c.copy}</small></span>
            <ArrowUpRight size={21}/>
          </Link>)}
        </div>
      </div>
      <div className="pw-photo">
        <img loading="lazy" src={hero} alt="A woman driving with a passenger"/>
        <div><BadgeCheck size={21}/> Verified driver</div>
      </div>
    </section>

    <section id="how" className="pw-wrap" data-arrive="">
      <p className="pw-label">How it works</p>
      <h2>From pickup to <em>drop-off.</em></h2>
      <div className="pw-stops">
        <svg viewBox="0 0 600 60" preserveAspectRatio="none" aria-hidden="true">
          <path d="M0 30 C115 -42 175 102 300 30 S480 102 600 30" pathLength="1"/>
        </svg>
        {steps.map((s) => <div key={s.title}>
          <span><s.icon size={24}/></span><h3>{s.title}</h3><p>{s.copy}</p>
        </div>)}
      </div>
    </section>

    <section id="vehicles" className="pw-vehicle">
      <div className="pw-wrap pw-split" data-arrive="">
        <div>
          <p className="pw-label">Vehicle options</p>
          <h2>What’s your <em>ride?</em></h2>
          <div className="pw-picker" role="group" aria-label="Choose a vehicle">
            {vehicles.map((v,i) => <button type="button" key={v.name} aria-pressed={index===i} onClick={()=>select(i)}>{v.name}</button>)}
          </div>
          <div aria-live="polite" aria-atomic="true">
            <strong>{ride.name} · From Rs {ride.price}</strong>
            <p>{ride.copy}</p>
          </div>
        </div>
        <div className="pw-showroom"><img key={ride.name} loading="lazy" src={ride.image} alt={ride.name}/></div>
      </div>
    </section>

    <section id="why" className="pw-wrap" data-arrive="">
      <p className="pw-label">Why Pink Wheel</p>
      <h2>Women moving <em>women.</em></h2>
      <div className="pw-benefits">{why.map(w=><div key={w.t}><w.icon size={26}/><h3>{w.t}</h3><p>{w.d}</p></div>)}</div>
    </section>
    <section id="safety" className="pw-night">
      <div className="pw-wrap pw-split" data-arrive="">
        <div><p className="pw-label">Safety features</p><h2>With you at<br/><em>every turn.</em></h2>
          <Link className="mt-5 inline-block underline underline-offset-4" to="/safety">Read the ride safety guidelines</Link></div>
        <ul>{safety.map(s=><li key={s.t}><s.icon size={20}/>{s.t}</li>)}</ul>
      </div>
    </section>
    <section id="drive" className="pw-wrap pw-split" data-arrive="">
      <img className="pw-driver" width={1080} height={1920} loading="lazy" src={driver.url} alt="Woman holding her car keys"/>
      <div><p className="pw-label">Become a driver</p><h2>Drive on<br/><em>your time.</em></h2>
        <ul><li><Clock/>Choose your own hours</li><li><Users/>Ride with women only</li><li><Wallet/>Track daily and total earnings</li></ul>
        <Link className="pw-apply" to="/blog/become-a-driver" aria-label="Become a Driver — read the guide">Become a Driver <ArrowUpRight size={19}/></Link>
      </div>
    </section>
    <LatestStories />
    <section id="faq" className="pw-wrap pw-split" data-arrive="">
      <h2>Questions,<br/><em>answered.</em></h2>
      <Accordion type="single" collapsible className="max-w-2xl rounded-2xl border bg-card px-5">
          {faqs.map((f) => (
            <AccordionItem key={f.q} value={f.q}>
              <AccordionTrigger className="text-left font-semibold">{f.q}</AccordionTrigger>
              <AccordionContent className="text-muted-foreground">{f.a}</AccordionContent>
            </AccordionItem>
          ))}
        </Accordion>
    </section>
    <footer id="contact" className="border-t bg-secondary/50">
        <div className="mx-auto grid max-w-6xl gap-6 px-5 py-12 sm:grid-cols-3">
          <div><OpenWheelLogo className="text-foreground" markClassName="text-primary" /><a className="mt-4 block text-sm font-semibold underline" href="/blog">Pink Wheel Blog</a><nav aria-label="Lahore travel calculators" className="mt-4 flex flex-wrap gap-x-5 gap-y-3 text-sm font-semibold text-[#96365c] underline underline-offset-4"><a href="/rides-in-lahore">Lahore commute calculator</a><a href="/drive-in-lahore">Driver earnings calculator</a></nav></div>
          <div className="text-sm">
            <p className="font-semibold">Contact</p>
            <p className="mt-2 flex items-center gap-2 text-muted-foreground"><Mail className="h-4 w-4" /> support@pinkwheelpk.com</p>
            <p className="mt-1 flex items-center gap-2 text-muted-foreground"><Phone className="h-4 w-4" /> +92 340 6289894</p>
          </div>
          <div className="text-sm">
            <p className="font-semibold">24/7 Safety line</p>
            <p className="mt-2 text-muted-foreground">Always here, day or night.</p>
          </div>
        </div>
        <InfoFooter />
        <div className="pb-8" />
      </footer>
  </div>;
}
