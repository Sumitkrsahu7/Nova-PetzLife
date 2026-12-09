import { NextRequest, NextResponse } from "next/server";
import { fail } from "@/lib/api-response";
import { requireAdmin } from "@/lib/auth";
import { query } from "@/lib/db";
import type { RowDataPacket } from "mysql2/promise";

export async function GET(request: NextRequest) {
  const auth = await requireAdmin(request);
  if (!auth.ok) return fail(auth.message, auth.status);

  try {
    const rows = await query<RowDataPacket[]>(
      `SELECT o.order_number, o.created_at, o.order_status, o.payment_method, o.payment_status,
              o.total_amount, o.discount_amount, o.delivery_charge, o.cod_fee, o.final_payable_amount,
              c.email
       FROM orders o
       LEFT JOIN customers c ON c.id = o.customer_id
       ORDER BY o.created_at DESC
       LIMIT 1000`
    );

    const header =
      "OrderNumber,Date,Status,PaymentMethod,PaymentStatus,Subtotal,Discount,Delivery,CodFee,FinalAmount,CustomerEmail";
    const lines = rows.map((r) =>
      [
        r.order_number,
        new Date(r.created_at as string | Date).toISOString().slice(0, 10),
        r.order_status,
        r.payment_method,
        r.payment_status,
        r.total_amount,
        r.discount_amount,
        r.delivery_charge,
        r.cod_fee || 0,
        r.final_payable_amount,
        r.email || "",
      ]
        .map((v) => `"${String(v).replace(/"/g, '""')}"`)
        .join(",")
    );

    const csv = [header, ...lines].join("\n");
    return new NextResponse(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": 'attachment; filename="sales-report.csv"',
      },
    });
  } catch (err) {
    console.error("Sales report CSV error:", err);
    return fail("Failed to export sales report CSV", 500);
  }
}
