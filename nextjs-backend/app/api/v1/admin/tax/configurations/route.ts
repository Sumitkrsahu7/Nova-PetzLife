import { NextRequest } from "next/server";
import { z } from "zod";
import { badRequest, created, fail, ok, serverError } from "@/lib/api-response";
import { requireAdmin } from "@/lib/auth";
import { execute, query } from "@/lib/db";
import type { RowDataPacket } from "mysql2/promise";

const taxSchema = z.object({
  taxName: z.string().min(1).max(100),
  taxRate: z.coerce.number().min(0).max(100),
  hsnCode: z.string().max(50).optional().nullable(),
  isActive: z.boolean().optional().default(true),
});

export async function GET(request: NextRequest) {
  const auth = await requireAdmin(request);
  if (!auth.ok) return fail(auth.message, auth.status);

  try {
    const rows = await query<RowDataPacket[]>(
      "SELECT * FROM tax_configurations ORDER BY id DESC"
    );
    return ok(
      rows.map((t) => ({
        id: Number(t.id),
        taxName: t.tax_name || t.name || "GST",
        taxRate: Number(t.tax_rate || t.rate || 0),
        hsnCode: t.hsn_code || "",
        isActive: Boolean(t.is_active ?? 1),
      })),
      "Tax configurations fetched"
    );
  } catch (err) {
    console.error("Admin tax GET error:", err);
    return serverError("Failed to fetch tax configurations");
  }
}

export async function POST(request: NextRequest) {
  const auth = await requireAdmin(request);
  if (!auth.ok) return fail(auth.message, auth.status);

  const body = await request.json().catch(() => null);
  const parsed = taxSchema.safeParse(body);
  if (!parsed.success) return badRequest("Invalid tax configuration payload");

  const d = parsed.data;
  try {
    const res = await execute(
      "INSERT INTO tax_configurations (tax_name, tax_rate, hsn_code, is_active, created_at) VALUES (?, ?, ?, ?, NOW())",
      [d.taxName.trim(), d.taxRate, d.hsnCode || null, d.isActive ? 1 : 0]
    );
    return created({ id: res.insertId, ...d }, "Tax configuration created");
  } catch (err) {
    console.error("Admin tax POST error:", err);
    return serverError("Failed to create tax configuration");
  }
}
