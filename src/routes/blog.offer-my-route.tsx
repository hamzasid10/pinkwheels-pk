import { createFileRoute } from "@tanstack/react-router";
import { guideHead, RideGuide } from "@/components/home/RideGuide";
import photo from "@/assets/home/campus-scooty-ride-wide.webp.asset.json";

const article = { image: photo.url, ...{
  "slug": "offer-my-route",
  "title": "How to offer empty seats on your route",
  "category": "Driver guide",
  "alt": "A woman travelling by scooty near a campus",
  "description": "A guide for approved Pink Wheel drivers to post a Pink Pool route, set a price per seat and review passenger requests.",
  "lead": "Already driving to work or campus? An approved Pink Wheel driver can post a planned journey and invite women travelling in the same direction to request a seat.",
  "steps": [
    [
      "Set your route and departure",
      "Open Offer My Route. Select your starting location and destination, then enter the date and departure time. Use a recognisable public meeting point. If you can leave a little earlier or later, choose the flexible departure option."
    ],
    [
      "List seats and set a price",
      "Select the vehicle you’ll actually use. Count the passenger seats available, excluding your own. Enter a price for one passenger. For example, if two passengers will each pay Rs 150, enter 150 as the price per seat."
    ],
    [
      "Choose how far you can detour",
      "Maximum pickup deviation sets how far you’re willing to go off your planned route. Choose a limit that leaves enough time to reach your destination. Use Notes for details such as ‘Meet at the main gate’."
    ],
    [
      "Publish and review requests",
      "Check the journey summary and select Post My Route. Open Manage my routes to review requests. Check the pickup, drop-off and number of seats before accepting each one."
    ]
  ],
  "tip": "A route listing describes a planned trip. If you want to receive individual ride requests instead, use the online option in your approved driver dashboard."
} };

export const Route = createFileRoute("/blog/offer-my-route")({
  head: () => guideHead(article),
  component: () => <RideGuide article={article}/>,
});
