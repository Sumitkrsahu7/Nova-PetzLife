import { NextRequest, NextResponse } from "next/server";
import { fail, serverError } from "@/lib/api-response";
import { requireAdminPermission } from "@/lib/auth";
import { buildMultiPageA4Pdf, wrapText } from "@/lib/pdf-builder";
import { getSalesReportData } from "@/lib/sales-report";

export async function GET(request: NextRequest) {
  const auth = await requireAdminPermission(request, ["VIEW_ANALYTICS"]);
  if (!auth.ok) return fail(auth.message, auth.status);

  try {
    const sp = request.nextUrl.searchParams;
    const period = sp.get("period") || "WEEKLY";
    const dateStr = sp.get("date")?.trim() || new Date().toISOString().slice(0, 10);
    const report = await getSalesReportData(period, dateStr);

    const lines: string[] = [
      "NOVA PETZLIFE - AUDITED SALES REPORT",
      `Period       : ${report.period} (${report.formattedDateRange})`,
      `Generated At : ${new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} IST`,
      "==========================================================================",
      "SUMMARY METRICS",
      `Total Orders        : ${report.totalOrders}`,
      `Successful Orders   : ${report.successfulOrders}   | Pending  : ${report.pendingOrders}`,
      `Cancelled Orders    : ${report.cancelledOrders}   | Refunded : ${report.refundedOrders}   | Failed : ${report.failedOrders}`,
      `Total Units Sold    : ${report.totalUnitsSold}`,
      `Item Subtotal       : INR ${report.itemSubtotal.toFixed(2)}`,
      `Total Discounts     : INR ${report.totalDiscounts.toFixed(2)}`,
      `Delivery Charges    : INR ${report.totalShipping.toFixed(2)}`,
      `Total Tax           : INR ${report.totalTax.toFixed(2)}`,
      `Customer Receipts   : INR ${report.customerReceipts.toFixed(2)}`,
      `Average Order Value : INR ${report.averageOrderValue.toFixed(2)}`,
      "==========================================================================",
    ];

    if (report.productBreakdown.length > 0) {
      lines.push(
        "PRODUCT-WISE SALES BREAKDOWN",
        "PRODUCT                                        UNITS       REVENUE(INR)",
        "--------------------------------------------------------------------------"
      );
      for (const p of report.productBreakdown) {
        const wrapped = wrapText(p.productName, 44);
        lines.push(
          `${wrapped[0].padEnd(46)} ${String(p.unitsSold).padStart(5)}    ${p.revenue.toFixed(2).padStart(14)}`
        );
        for (let k = 1; k < wrapped.length; k++) {
          lines.push(`  ${wrapped[k]}`);
        }
      }
      lines.push("==========================================================================");
    }

    lines.push(
      "ORDER DETAILS",
      "ORDER NUMBER          DATE        STATUS            QTY     TOTAL(INR)",
      "--------------------------------------------------------------------------"
    );

    if (report.orders.length === 0) {
      lines.push("No orders recorded for the selected reporting period.");
    } else {
      for (const o of report.orders) {
        lines.push(
          `${o.orderNumber.padEnd(21)} ${o.formattedDate.padEnd(11)} ${o.orderStatus.padEnd(17)} ${String(o.itemsCount).padStart(3)}  ${o.grandTotal.toFixed(2).padStart(13)}`
        );
        const custLine = `  Customer: ${o.customerName}${o.paymentMethod ? ` | ${o.paymentMethod} (${o.paymentStatus})` : ""}`;
        for (const w of wrapText(custLine, 72)) {
          lines.push(w);
        }
      }
    }

    const pdfBuf = buildMultiPageA4Pdf(lines);
    return new NextResponse(new Uint8Array(pdfBuf), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="sales-report-${report.queryDate}.pdf"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    console.error("Sales report PDF error:", err);
    return serverError("Failed to generate sales report PDF");
  }
}
