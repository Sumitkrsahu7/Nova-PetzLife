import { NextRequest } from "next/server";
import { z } from "zod";
import { badRequest, fail, notFound, ok, serverError } from "@/lib/api-response";
import { requireAdmin } from "@/lib/auth";
import { execute } from "@/lib/db";

const taxUpdateSchema = z.object({
  taxName: z.string().min(1).max(100),
  taxRate: z.coerce.number().min(0).max(100),
  taxType: z.string().max(40).optional().default("GST"),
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
    const res = await execute(
      `UPDATE tax_configurations
       SET tax_name = ?, tax_rate = ?, tax_type = ?, is_active = ?, updated_at = NOW()
       WHERE id = ?`,
      [d.taxName.trim(), d.taxRate, d.taxType, d.isActive ? 1 : 0, Number(id)]
    );
    if (res.affectedRows === 0) return notFound("Tax configuration not found");
    return ok({ id: Number(id), ...d }, "Tax configuration updated");
  } catch (err) {
    console.error("Admin tax config PUT error:", err);
    return serverError("Failed to update tax configuration");
  }
}
