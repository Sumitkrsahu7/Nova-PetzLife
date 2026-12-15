import { ok, serverError } from "@/lib/api-response";
import { getActiveDailyOffersList } from "@/lib/daily-offers";

export async function GET() {
  try {
    const offers = await getActiveDailyOffersList(1);
    if (offers.length === 0) {
      return ok(null, "No active daily offer");
    }
    return ok(offers[0], "Active daily offer fetched");
  } catch (err) {
    console.error("Daily offer error:", err);
    return serverError("Failed to fetch daily offer");
  }
}
