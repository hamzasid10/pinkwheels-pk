import { createFileRoute, Link } from "@tanstack/react-router";
import { InfoPage } from "@/components/InfoPage";
import { SITE } from "@/lib/site";
import { Logo } from "@/components/Brand";

export const Route = createFileRoute("/about")({
  head: () => ({
    links: [{ rel: "canonical", href: "https://pinkwheelpk.com/about" }],
    meta: [
      { property: "og:url", content: "https://pinkwheelpk.com/about" },
      { title: "About Pink Wheel | Ride Sharing for Women in Pakistan" },
      { name: "description", content: "Learn how Pink Wheel connects women riders with female drivers in Lahore. Compare private trips and shared commutes with Pink Pool." },
      { property: "og:title", content: "About Pink Wheel | Ride Sharing for Women in Pakistan" },
      { property: "og:description", content: "Women Moving Women — verified female drivers for women riders in Pakistan." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: () => (
    <InfoPage title="About Pink Wheel">
      <Logo variant="full" className="justify-center" />
      <p><b>Women Moving Women.</b> Pink Wheel is a ride platform made only for women in Pakistan — every rider and every driver is a woman.</p>
      <h2>Private rides with female drivers in Lahore</h2>
      <p>Book a car, scooty or bike with a verified female driver, or share a seat on a driver's route with Pink Pool for a lower price. Every trip has a Trip PIN, live tracking, SOS and trip sharing.</p>
      <h2>How Pink Pool works</h2>
      <p>Travelling to campus or the office? Check the pickup point, destination and departure time on a driver’s posted route. Choose a shared seat if the trip fits your schedule. For a different pickup time or a door-to-door journey, choose a private ride instead.</p>
      <p>If you’re already driving that way, choose Offer My Route and list the seats you have available.</p>
      <p><Link to="/" className="underline">Explore Pink Wheel ride options</Link> or <Link to="/safety" className="underline">learn about Trip PINs and ride safety</Link>.</p>
      <p>We currently serve Lahore, Gujranwala, Islamabad and Rawalpindi.</p>
      <p className="text-sm text-muted-foreground">App version {SITE.version}</p>
    </InfoPage>
  ),
});
