import { createFileRoute } from "@tanstack/react-router";
import { guideHead, RideGuide } from "@/components/home/RideGuide";
import photo from "@/assets/home/rider-choosing-fare-wide.webp.asset.json";

const article = { image: photo.url, ...{
  "slug": "book-a-ride",
  "title": "How to book your first Pink Wheel ride",
  "category": "Rider guide",
  "alt": "A rider checking her phone as a car arrives",
  "description": "Learn how to set a pickup in Lahore, choose a car, scooty or bike, compare driver offers and start your trip with a PIN.",
  "lead": "If you’re leaving a busy campus or shopping centre, a clear pickup point can save you a phone call. Start with the gate you’ll actually use, then choose a ride that suits your trip.",
  "steps": [
    [
      "Choose a pickup point you can both find",
      "In Book a Ride, check the current location pin. If you’re inside a large building, select the entrance where the driver can stop. Choose your destination from the suggestions and tap Continue."
    ],
    [
      "Pick a vehicle and check the fare",
      "A car gives you more space for bags or fellow passengers. For a solo trip, compare the scooty and bike options. Check the suggested fare in rupees, adjust your offer within the available range if you want to, then tap Find drivers."
    ],
    [
      "Review the offer before accepting",
      "Check the proposed fare and pickup estimate. If a driver suggests a different amount, review it before accepting. If the search ends without a match, check your pickup point and try Search again."
    ],
    [
      "Check the vehicle before sharing your PIN",
      "Compare the driver’s name, vehicle and registration number with your booking. Once they match and you’re ready to start, give the driver your four-digit Trip PIN. You can follow the ride and share the trip with someone you trust."
    ]
  ],
  "tip": "For a regular commute, compare your private ride with a Pink Pool seat. A shared route can work well if your departure time is flexible."
} };

export const Route = createFileRoute("/blog/book-a-ride")({
  head: () => guideHead(article),
  component: () => <RideGuide article={article}/>,
});
