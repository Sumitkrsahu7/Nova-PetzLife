import { NextRequest } from "next/server";
import { fail, ok, serverError } from "@/lib/api-response";
import { requireAdmin } from "@/lib/auth";
import { queryOne } from "@/lib/db";
import type { RowDataPacket } from "mysql2/promise";

export async function GET(request: NextRequest) {
  const auth = await requireAdmin(request);
  if (!auth.ok) return fail(auth.message, auth.status);

  try {
    const stats = await queryOne<
      RowDataPacket & { cnt: number; total_discount: string | number }
    >(
      "SELECT COUNT(*) AS cnt, COALESCE(SUM(discount_applied), 0) AS total_discount FROM welcome_offer_redemptions"
    );

    return ok(
      {
        redemptionCount: Number(stats?.cnt || 0),
        totalDiscountGiven: Number(stats?.total_discount || 0),
      },
      "Welcome offer stats fetched"
    );
  } catch (err) {
    console.error("Admin welcome offer stats GET error:", err);
    return serverError("Failed to fetch welcome offer stats");
  }
}
