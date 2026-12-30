import { createFileRoute, Navigate } from "@tanstack/react-router";
import { HERO_SLIDES, WIDE_MEDIA } from "@/components/home/HeroCarousel";
import { PublicLanding } from "@/components/home/PublicLanding";
import { useInstalledApp } from "@/lib/installed-app";

const firstSlide = HERO_SLIDES[0];

const homeUrl = "https://pinkwheelpk.com/";
const title = "Pink Wheel | Women-Only Ride Booking App in Lahore";
const description =
  "Book a car, scooty or bike with a verified female driver in Lahore, Pakistan. Choose a private ride or find a shared ride with Pink Pool.";
const previewImage = new URL(firstSlide.wide, homeUrl).href;

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title },
      { name: "description", content: description },
      { property: "og:site_name", content: "Pink Wheel" },
      { property: "og:url", content: homeUrl },
      { property: "og:title", content: title },
      { property: "og:description", content: description },
      { property: "og:type", content: "website" },
      { property: "og:image", content: previewImage },
      { property: "og:image:alt", content: "A Pink Wheel driver with two women passengers" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:image", content: previewImage },
    ],
    scripts: [
      {
        type: "application/ld+json",
        children: JSON.stringify({
          "@context": "https://schema.org",
          "@graph": [
            { "@type": "Organization", "@id": homeUrl + "#organization", name: "Pink Wheel",
              alternateName: "PinkWheel", url: homeUrl, email: "support@pinkwheelpk.com" },
            { "@type": "WebSite", "@id": homeUrl + "#website", name: "Pink Wheel", alternateName: "PinkWheel",
              url: homeUrl, publisher: { "@id": homeUrl + "#organization" } },
            { "@type": "Service", "@id": homeUrl + "#rides", name: "Pink Wheel rides for women",
              serviceType: "Women-only ride booking and ride sharing", url: homeUrl,
              areaServed: { "@type": "City", name: "Lahore", containedInPlace: { "@type": "Country", name: "Pakistan" } },
              provider: { "@id": homeUrl + "#organization" } },
            { "@type": "WebPage", url: homeUrl, name: title, description,
              isPartOf: { "@id": homeUrl + "#website" }, mainEntity: { "@id": homeUrl + "#rides" },
              primaryImageOfPage: { "@type": "ImageObject", contentUrl: previewImage } },
          ],
        }).replace(/</g, "\\u003c"),
      },
    ],
    links: [
      { rel: "canonical", href: homeUrl },
      // Preload only the first slide, in the shape this screen will show.
      { rel: "preload", as: "image", href: firstSlide.wide, media: WIDE_MEDIA, fetchPriority: "high" },
      { rel: "preload", as: "image", href: firstSlide.portrait, media: `not all and ${WIDE_MEDIA}`, fetchPriority: "high" },
    ],
  }),
  component: Home,
});

// The installed app opens authentication; browsers get the public website.
// The split is by how the app was opened (see the pre-paint script in __root), never by screen width.
function Home() {
  const installed = useInstalledApp();
  if (installed) return <Navigate to="/auth" replace />;
  return (
    <div className="public-site">
      <PublicLanding />
    </div>
  );
}
