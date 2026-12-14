import { NextRequest } from "next/server";
import { z } from "zod";
import { badRequest, created, fail, ok, serverError } from "@/lib/api-response";
import { requireAdmin } from "@/lib/auth";
import { execute, query } from "@/lib/db";
import type { RowDataPacket } from "mysql2/promise";

const taxSchema = z.object({
  taxName: z.string().min(1).max(100),
  hsnCode: z.string().min(1).max(50),
  cgstRate: z.coerce.number().min(0).max(50).optional(),
  sgstRate: z.coerce.number().min(0).max(50).optional(),
  igstRate: z.coerce.number().min(0).max(100).optional(),
  taxRate: z.coerce.number().min(0).max(100).optional(),
  pricingMode: z.enum(["INCLUSIVE", "EXCLUSIVE"]).optional().default("INCLUSIVE"),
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
      rows.map((t) => {
        const cgst = Number(t.cgst_rate || 0);
        const sgst = Number(t.sgst_rate || 0);
        const igst = Number(t.igst_rate || 0);
        return {
          id: Number(t.id),
          taxName: t.tax_name || t.name || "GST",
          hsnCode: t.hsn_code || "",
          cgstRate: cgst,
          sgstRate: sgst,
          igstRate: igst,
          taxRate: igst || cgst + sgst,
          pricingMode: t.pricing_mode === "EXCLUSIVE" ? "EXCLUSIVE" : "INCLUSIVE",
          isActive: Boolean(t.is_active ?? 1),
        };
      }),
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
  const fallbackTotal = d.taxRate ?? 0;
  const cgstRate = d.cgstRate ?? Math.round((fallbackTotal / 2) * 100) / 100;
  const sgstRate = d.sgstRate ?? Math.round((fallbackTotal - cgstRate) * 100) / 100;
  const igstRate = d.igstRate ?? Math.round((cgstRate + sgstRate) * 100) / 100;

  try {
    const res = await execute(
      `INSERT INTO tax_configurations (tax_name, hsn_code, cgst_rate, sgst_rate, igst_rate, pricing_mode, is_active, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, NOW())`,
      [
        d.taxName.trim(),
        d.hsnCode.trim(),
        cgstRate,
        sgstRate,
        igstRate,
        d.pricingMode,
        d.isActive ? 1 : 0,
      ]
    );
    return created(
      {
        id: res.insertId,
        taxName: d.taxName.trim(),
        hsnCode: d.hsnCode.trim(),
        cgstRate,
        sgstRate,
        igstRate,
        taxRate: igstRate,
        pricingMode: d.pricingMode,
        isActive: d.isActive,
      },
      "Tax configuration created"
    );
  } catch (err) {
    console.error("Admin tax POST error:", err);
    return serverError("Failed to create tax configuration");
  }
}
