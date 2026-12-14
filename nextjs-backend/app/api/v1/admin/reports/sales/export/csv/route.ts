import { NextRequest, NextResponse } from "next/server";
import { fail } from "@/lib/api-response";
import { requireAdminPermission } from "@/lib/auth";
import { getSalesReportData } from "@/lib/sales-report";
import { sanitizeCsvCell } from "@/lib/gst";

export async function GET(request: NextRequest) {
  const auth = await requireAdminPermission(request, ["VIEW_ANALYTICS"]);
  if (!auth.ok) return fail(auth.message, auth.status);

  try {
    const sp = request.nextUrl.searchParams;
    const period = sp.get("period") || "WEEKLY";
    const dateStr = sp.get("date")?.trim() || new Date().toISOString().slice(0, 10);
    const report = await getSalesReportData(period, dateStr);

    const header =
      "OrderNumber,Date,Status,PaymentMethod,PaymentStatus,Subtotal,Discount,Delivery,Tax,FinalAmount,CustomerEmail";
    const lines = report.orders.map((r) =>
      [
        r.orderNumber,
        r.formattedDate,
        r.orderStatus,
        r.paymentMethod,
        r.paymentStatus,
        r.subtotal,
        r.discountAmount,
        r.shippingAmount,
        r.taxAmount,
        r.grandTotal,
        r.customerEmail,
      ]
        .map((v) => sanitizeCsvCell(v))
        .join(",")
    );

    const csv = [header, ...lines].join("\n");
    return new NextResponse(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="sales-report-${report.queryDate}.csv"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    console.error("Sales report CSV error:", err);
    return fail("Failed to export sales report CSV", 500);
  }
}
