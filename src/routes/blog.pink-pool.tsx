import { createFileRoute } from "@tanstack/react-router";
import { guideHead, RideGuide } from "@/components/home/RideGuide";
import photo from "@/assets/home/women-car-ride-wide-v2.webp.asset.json";

const article = { image: photo.url, ...{
  "slug": "pink-pool",
  "title": "How to find a shared ride with Pink Pool",
  "category": "Rider guide",
  "alt": "Women sharing a car ride",
  "description": "Find a shared ride with a woman driver, compare prices per seat and check when your Pink Pool request is confirmed.",
  "lead": "A Pink Pool driver is already making a trip and has seats to share. The best match is a route that fits both ends of your journey and the time you need to leave.",
  "steps": [
    [
      "Start with your daily journey",
      "Enter your pickup and destination in Pink Pool and choose Find my match. If you’re going to university, check which campus entrance is closest to the posted route."
    ],
    [
      "Compare the whole trip",
      "Select View Route. Read the departure time, available seats, pickup limits and price per seat. Allow time to get to the meeting point. A driver heading to the right neighbourhood may still be too far from your pickup."
    ],
    [
      "Request your seats",
      "Enter your pickup, drop-off, number of seats and emergency contact. Check the total before selecting Confirm request. For example, two seats at Rs 150 each cost Rs 300 in total."
    ],
    [
      "Wait for the driver’s decision",
      "A pending request is still waiting for approval. Check Your seat before leaving for the pickup. If your plans change, use Cancel Seat so the driver knows you won’t be joining."
    ]
  ],
  "tip": "If no route fits your schedule, a private ride lets you choose your own pickup and destination."
} };

export const Route = createFileRoute("/blog/pink-pool")({
  head: () => guideHead(article),
  component: () => <RideGuide article={article}/>,
});
