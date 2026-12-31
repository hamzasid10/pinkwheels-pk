import { blogCover } from "./blogCover";
import car from "@/assets/hero.jpg";
import pool from "@/assets/home/women-car-ride-wide-v2.webp.asset.json";
import fare from "@/assets/home/rider-choosing-fare-wide.webp.asset.json";
import driver from "@/assets/home/woman-driver-keys-wide.webp.asset.json";
import campus from "@/assets/home/campus-scooty-ride-wide.webp.asset.json";

const photos = {
  car: [car, "A woman driver with a passenger"],
  pool: [pool.url, "Women sharing a car ride"],
  fare: [fare.url, "A rider checking her phone"],
  driver: [driver.url, "A driver holding her car keys"],
  campus: [campus.url, "A scooty ride near campus"],
} as const;
type Summary = {slug:string; title:string; category:string; description:string; coverAlt?:string; photo:keyof typeof photos};
type Post = Summary & {lead:string; steps:string[][]; tip:string; chart?:string[][]; checklist?:string[]; faq?:string[][]; sources?:{label:string;url:string}[]};
const lists = import.meta.glob<Summary[]>("../../content/blog/*.index.json", { eager:true, import:"default" });
const batches = import.meta.glob<Post[]>(["../../content/blog/*.json","!../../content/blog/*.index.json"], { import:"default" });

function withPhoto(s: Summary, date:string) {
  const [image,alt] = photos[s.photo];
  return { ...s, ...(blogCover(s.slug, s.coverAlt) ?? {image, alt}), date };
}
export const posts = Object.keys(lists).sort().reverse().flatMap(path =>
  (lists[path] ?? []).map(s => withPhoto(s, (path.split("/").pop() ?? "").slice(0,10)))
);
export const guides = ([
  {
    "slug": "book-a-ride",
    "title": "How to book your first Pink Wheel ride",
    "description": "Learn how to set a pickup in Lahore, choose a car, scooty or bike, compare driver offers and start your trip with a PIN.",
    "category": "Rider guide",
    "photo": "fare"
  },
  {
    "slug": "pink-pool",
    "title": "How to find a shared ride with Pink Pool",
    "description": "Find a shared ride with a woman driver, compare prices per seat and check when your Pink Pool request is confirmed.",
    "category": "Rider guide",
    "photo": "pool"
  },
  {
    "slug": "offer-my-route",
    "title": "How to offer empty seats on your route",
    "description": "A guide for approved Pink Wheel drivers to post a Pink Pool route, set a price per seat and review passenger requests.",
    "category": "Driver guide",
    "photo": "campus"
  },
  {
    "slug": "become-a-driver",
    "title": "How to become a Pink Wheel driver",
    "description": "Prepare your CNIC, driving licence and vehicle documents, complete Pink Wheel’s six application steps and check your approval status.",
    "category": "Driver guide",
    "photo": "driver"
  }
] as const).map(s => withPhoto(s, ""));
export async function getArticle(slug:string) {
  const item = posts.find(s=>s.slug===slug);
  if (!item) return null;
  const loadBatch = batches["../../content/blog/"+item.date+".json"];
  if (!loadBatch) return null;
  const batch = await loadBatch();
  const content = batch.find(s=>s.slug===slug);
  return content ? { ...content, ...item } : null;
}
export function prettyDate(date:string) {
  return new Intl.DateTimeFormat("en-GB",{day:"numeric",month:"short",year:"numeric",timeZone:"UTC"}).format(new Date(date+"T00:00:00Z"));
}
