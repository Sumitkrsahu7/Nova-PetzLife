import { ok } from "@/lib/api-response";

const FAQS = [
  {
    category: "Delivery & Coverage",
    question: "Where does Nova PetzLife deliver?",
    answer:
      "We deliver across Thiruvananthapuram within our configured local delivery radius from our Kuravankonam store. Enter your 6-digit PIN code or use GPS on the Delivery or Checkout page to check live availability.",
  },
  {
    category: "Delivery & Coverage",
    question: "How fast is local delivery?",
    answer:
      "Orders placed before 5:00 PM are eligible for same-day local delivery slots. Orders placed later are scheduled for the next available morning or afternoon slot.",
  },
  {
    category: "Orders & Payments",
    question: "What payment methods are accepted?",
    answer:
      "We accept UPI, Credit/Debit Cards, NetBanking via Razorpay, as well as Cash on Delivery (COD) for eligible local orders.",
  },
  {
    category: "Orders & Payments",
    question: "How can I download my order receipt or invoice?",
    answer:
      "Open your Account -> My Orders, select your order, and click View Invoice to inspect or print your itemized receipt.",
  },
  {
    category: "Returns & Refunds",
    question: "What is your return and replacement policy?",
    answer:
      "Unopened and undamaged pet food or accessory items in original packaging can be requested for return within 7 days of delivery from your order details or by raising a support ticket.",
  },
  {
    category: "Pet Nutrition",
    question: "How do I get personalized food recommendations for my pet?",
    answer:
      "Add your pet's profile (species, breed, life stage, and weight) under Account -> My Pets to view tailored AI Nutrition Match suggestions.",
  },
];

export async function GET() {
  return ok(FAQS, "FAQs fetched");
}
