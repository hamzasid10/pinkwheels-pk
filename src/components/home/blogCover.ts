const descriptions: Record<string, string> = {
  "ladies-pick-and-drop-service-lahore": "A commuter approaching a white van at a tree-lined pickup point",
  "best-ride-apps-women-lahore": "A rider checking two locations on a phone map beside a street",
  "how-to-book-female-driver-lahore": "A passenger greeting her driver through the car window",
  "women-only-taxi-services-pakistan": "A pink taxi passing Lahore’s Badshahi Mosque",
  "affordable-transport-female-university-students": "Two students boarding a city bus with backpacks",
  "earn-as-female-driver-pakistan": "A driver recording expenses beside receipts and car keys",
  "female-bike-ride-service-lahore": "Two helmeted women travelling by motorcycle",
  "lahore-campus-pickup": "A student waiting beside a brick campus entrance",
  "monthly-commute-budget": "A coin purse and transit card beside a notebook",
  "pink-pool-shift-timing": "A nurse with a travel mug meeting a car at dawn",
  "driver-pickup-detours": "A driver approaching a fork in the road at sunset",
  "trip-pin-before-pickup": "A passenger checking a masked four-digit code on her phone",
  "book-a-ride": "A passenger opening the rear door of a white car",
  "pink-pool": "Two passengers chatting with their seat belts fastened",
  "offer-my-route": "Available seats in the back of a car",
  "become-a-driver": "A woman standing beside her parked hatchback"
};

export function blogCover(slug: string, coverAlt?: string) {
  const alt = coverAlt?.trim() || descriptions[slug];
  return alt ? { image: "/blog-covers/" + slug + ".webp", alt } : null;
}
