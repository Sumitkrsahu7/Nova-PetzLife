import { ok, serverError } from "@/lib/api-response";
import { getActiveDailyOffersList } from "@/lib/daily-offers";

export async function GET() {
  try {
    const offers = await getActiveDailyOffersList();
    return ok(offers, "Active daily offers fetched");
  } catch (err) {
    console.error("Active daily offers error:", err);
    return serverError("Failed to fetch active daily offers");
  }
}
