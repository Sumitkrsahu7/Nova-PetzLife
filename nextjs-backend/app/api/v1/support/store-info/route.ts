import { ok, serverError } from "@/lib/api-response";
import { queryOne } from "@/lib/db";
import type { RowDataPacket } from "mysql2/promise";

export async function GET() {
  try {
    const loc = await queryOne<RowDataPacket>(
      "SELECT * FROM shop_location ORDER BY id DESC LIMIT 1"
    );
    return ok(
      {
        shopName: loc?.shop_name || "NOVA PETZLIFE",
        listingName: "Nova PetzLife — Kuravankonam",
        address:
          loc?.address_line ||
          "Kuravankonam Junction, Kuravankonam Ambalamukku Road",
        landmark: "Kuravankonam Junction",
        city: loc?.city || "Thiruvananthapuram",
        state: loc?.state || "Kerala",
        country: loc?.country || "India",
        postalCode: loc?.pin_code || "695003",
        latitude: Number(loc?.latitude || 8.528448),
        longitude: Number(loc?.longitude || 76.953268),
        deliveryRadiusKm: Number(loc?.delivery_radius_km || 20),
        phone: process.env.STORE_PHONE?.trim() || "+91 90480 00000",
        whatsapp: process.env.STORE_WHATSAPP?.trim() || process.env.STORE_PHONE?.trim() || "+91 90480 00000",
        email: process.env.SUPPORT_EMAIL?.trim() || "support@novapetzlife.com",
        openingHours: "9:30 AM – 8:30 PM (Mon–Sun)",
        availableServices: [
          "Same-Day Local Pet Nutrition Delivery",
          "Veterinary Diet & Supplement Guidance",
          "Cash on Delivery & Instant UPI",
        ],
      },
      "Store info fetched"
    );
  } catch (err) {
    console.error("Support store-info GET error:", err);
    return serverError("Failed to fetch store info");
  }
}
