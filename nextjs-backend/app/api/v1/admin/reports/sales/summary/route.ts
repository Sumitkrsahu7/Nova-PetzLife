import { NextRequest } from "next/server";
import { fail, ok, serverError } from "@/lib/api-response";
import { requireAdminPermission } from "@/lib/auth";
import { getSalesReportData } from "@/lib/sales-report";

export async function GET(request: NextRequest) {
  const auth = await requireAdminPermission(request, ["VIEW_ANALYTICS"]);
  if (!auth.ok) return fail(auth.message, auth.status);

  try {
    const sp = request.nextUrl.searchParams;
    const period = sp.get("period") || "WEEKLY";
    const dateStr = sp.get("date")?.trim() || new Date().toISOString().slice(0, 10);
    const data = await getSalesReportData(period, dateStr);
    return ok(data, "Sales report summary fetched");
  } catch (err) {
    console.error("Sales report summary error:", err);
    return serverError("Failed to generate sales report");
  }
}
