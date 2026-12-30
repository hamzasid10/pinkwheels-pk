import { createFileRoute } from "@tanstack/react-router";
import { guideHead, RideGuide } from "@/components/home/RideGuide";
import { blogCover } from "@/components/home/blogCover";

const article = { ...blogCover("become-a-driver")!, ...{
  "slug": "become-a-driver",
  "title": "How to become a Pink Wheel driver",
  "category": "Driver guide",
  "description": "Prepare your CNIC, driving licence and vehicle documents, complete Pink Wheel’s six application steps and check your approval status.",
  "lead": "Before you start, have your CNIC, driving licence, vehicle registration and phone ready. The application has six steps. You can use this page as a checklist while you prepare.",
  "steps": [
    [
      "Basic info",
      "Enter your name and contact details. Check the mobile number carefully and complete the address and emergency contact fields shown on your form."
    ],
    [
      "Identity",
      "Enter your CNIC number and upload clear images of the front and back of the card, along with a recent profile photo. Check that all four corners are visible and there’s no glare over the text."
    ],
    [
      "Licence",
      "Copy the licence number, expiry date and category from your driving licence. Upload the front of the licence. The back is optional."
    ],
    [
      "Vehicle",
      "Choose your vehicle type and enter the registration details. Upload the registration document and photos of the front and back of the vehicle. The form also accepts optional insurance and ownership documents."
    ],
    [
      "Agreements",
      "Read each agreement and tick the boxes you accept. If anything is unclear, contact Pink Wheel support before you continue."
    ],
    [
      "Submit and check approval",
      "Review the details and select Submit for approval. Check your driver dashboard for the review status. Once approved, you can go online for ride requests or offer seats on a planned Pink Pool route."
    ]
  ],
  "tip": "Upload identity documents only through the driver registration form. Don’t post your CNIC or phone number in public route notes."
} };

export const Route = createFileRoute("/blog/become-a-driver")({
  head: () => guideHead(article),
  component: () => <RideGuide article={article}/>,
});
