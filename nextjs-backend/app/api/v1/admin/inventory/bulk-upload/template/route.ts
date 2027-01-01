import { NextRequest, NextResponse } from "next/server";
import { fail } from "@/lib/api-response";
import { requireAdminPermission } from "@/lib/auth";
import { buildSampleTemplateCsv, buildSampleTemplateXlsx } from "@/lib/bulk-stock";

export async function GET(request: NextRequest) {
  const auth = await requireAdminPermission(request, [
    "INVENTORY_VIEW",
    "INVENTORY_EDIT",
    "MANAGE_INVENTORY",
  ]);
  if (!auth.ok) return fail(auth.message, auth.status);

  const format = (request.nextUrl.searchParams.get("format") || "xlsx").toLowerCase();

  if (format === "csv") {
    const csv = buildSampleTemplateCsv();
    return new NextResponse(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": 'attachment; filename="bulk_stock_update_template.csv"',
        "Cache-Control": "no-store",
      },
    });
  }

  const xlsxBuf = buildSampleTemplateXlsx();
  return new NextResponse(new Uint8Array(xlsxBuf), {
    status: 200,
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": 'attachment; filename="bulk_stock_update_template.xlsx"',
      "Cache-Control": "no-store",
    },
  });
}
