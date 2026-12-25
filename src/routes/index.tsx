import { createFileRoute, Navigate } from "@tanstack/react-router";
import { HERO_SLIDES, WIDE_MEDIA } from "@/components/home/HeroCarousel";
import { PublicLanding } from "@/components/home/PublicLanding";
import { useInstalledApp } from "@/lib/installed-app";

const firstSlide = HERO_SLIDES[0];

const homeUrl = "https://pinkwheelpk.com/";
const title = "Pink Wheel | Rides for Women in Lahore";
const description =
  "Book a car, scooty or bike with a verified woman driver in Lahore. Choose a private ride or share your journey with Pink Pool.";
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
            { "@type": "WebSite", name: "Pink Wheel", url: homeUrl },
            { "@type": "WebPage", url: homeUrl, name: title, description,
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
