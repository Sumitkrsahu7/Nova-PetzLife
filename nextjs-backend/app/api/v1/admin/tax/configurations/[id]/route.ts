import { NextRequest } from "next/server";
import { z } from "zod";
import { badRequest, fail, notFound, ok, serverError } from "@/lib/api-response";
import { requireAdmin } from "@/lib/auth";
import { execute } from "@/lib/db";

const taxUpdateSchema = z.object({
  taxName: z.string().min(1).max(100),
  hsnCode: z.string().min(1).max(50).optional(),
  cgstRate: z.coerce.number().min(0).max(50).optional(),
  sgstRate: z.coerce.number().min(0).max(50).optional(),
  igstRate: z.coerce.number().min(0).max(100).optional(),
  taxRate: z.coerce.number().min(0).max(100).optional(),
  pricingMode: z.enum(["INCLUSIVE", "EXCLUSIVE"]).optional().default("INCLUSIVE"),
  isActive: z.boolean().optional().default(true),
});

export async function PUT(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdmin(request);
  if (!auth.ok) return fail(auth.message, auth.status);

  const { id } = await context.params;
  if (!/^\d+$/.test(id)) return badRequest("Invalid tax configuration ID");

  const body = await request.json().catch(() => null);
  const parsed = taxUpdateSchema.safeParse(body);
  if (!parsed.success) return badRequest("Invalid tax configuration payload");

  try {
    const d = parsed.data;
    const fallbackTotal = d.taxRate ?? 0;
    const cgstRate = d.cgstRate ?? Math.round((fallbackTotal / 2) * 100) / 100;
    const sgstRate = d.sgstRate ?? Math.round((fallbackTotal - cgstRate) * 100) / 100;
    const igstRate = d.igstRate ?? Math.round((cgstRate + sgstRate) * 100) / 100;

    const res = await execute(
      `UPDATE tax_configurations
       SET tax_name = ?, hsn_code = COALESCE(?, hsn_code),
           cgst_rate = ?, sgst_rate = ?, igst_rate = ?,
           pricing_mode = ?, is_active = ?, updated_at = NOW()
       WHERE id = ?`,
      [
        d.taxName.trim(),
        d.hsnCode ? d.hsnCode.trim() : null,
        cgstRate,
        sgstRate,
        igstRate,
        d.pricingMode,
        d.isActive ? 1 : 0,
        Number(id),
      ]
    );
    if (res.affectedRows === 0) return notFound("Tax configuration not found");
    return ok(
      {
        id: Number(id),
        taxName: d.taxName.trim(),
        hsnCode: d.hsnCode?.trim(),
        cgstRate,
        sgstRate,
        igstRate,
        taxRate: igstRate,
        pricingMode: d.pricingMode,
        isActive: d.isActive,
      },
      "Tax configuration updated"
    );
  } catch (err) {
    console.error("Admin tax config PUT error:", err);
    return serverError("Failed to update tax configuration");
  }
}
