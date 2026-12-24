import { NextRequest } from "next/server";
import { ok } from "@/lib/api-response";

export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams;
  const product = sp.get("product")?.trim();
  const customMsg = sp.get("message")?.trim();
  const defaultMessage =
    customMsg ||
    (product
      ? `Hi Nova PetzLife! I have a question about ${product}.`
      : "Hi Nova PetzLife! I need help with pet nutrition / my order.");

  const rawDisplay = process.env.STORE_WHATSAPP?.trim() || process.env.STORE_PHONE?.trim() || "+91 90480 00000";
  const digits = rawDisplay.replace(/\D/g, "");
  const phoneNumber = digits.length === 10 ? `91${digits}` : (digits || "919048000000");
  const displayPhoneNumber = rawDisplay;
  const whatsappUrl = `https://wa.me/${phoneNumber}?text=${encodeURIComponent(
    defaultMessage
  )}`;

  return ok(
    {
      phoneNumber,
      displayPhoneNumber,
      defaultMessage,
      whatsappUrl,
    },
    "WhatsApp config fetched"
  );
}
