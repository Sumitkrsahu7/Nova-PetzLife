import { NextRequest } from "next/server";
import { z } from "zod";
import { badRequest, fail, ok, serverError } from "@/lib/api-response";
import { requireAdminPermission } from "@/lib/auth";
import { execute, queryOne } from "@/lib/db";
import type { RowDataPacket } from "mysql2/promise";

const pricingSchema = z.object({
  codChargeEnabled: z.boolean(),
  codChargeType: z.enum(["FIXED", "PERCENTAGE"]),
  codFixedFee: z.coerce.number().min(0),
  codPercentageFee: z.coerce.number().min(0).max(100),
  codMinFee: z.coerce.number().min(0).optional().nullable(),
  codMaxFee: z.coerce.number().min(0).optional().nullable(),
  codFreeAboveAmount: z.coerce.number().min(0).optional().nullable(),
  codLabel: z.string().min(1).max(120),
});

export async function GET(request: NextRequest) {
  const auth = await requireAdminPermission(request, ["PRODUCT_VIEW", "MANAGE_PRODUCTS", "MANAGE_PRICING"]);
  if (!auth.ok) return fail(auth.message, auth.status);

  try {
    const row = await queryOne<RowDataPacket>(
      "SELECT * FROM payment_pricing_configs ORDER BY id DESC LIMIT 1"
    );
    if (!row) return ok(null, "No payment pricing config");

    return ok(
      {
        id: Number(row.id),
        codChargeEnabled: Boolean(row.cod_charge_enabled),
        codChargeType: row.cod_charge_type,
        codFixedFee: Number(row.cod_fixed_fee || 0),
        codPercentageFee: Number(row.cod_percentage_fee || 0),
        codMinFee: row.cod_min_fee !== null ? Number(row.cod_min_fee) : null,
        codMaxFee: row.cod_max_fee !== null ? Number(row.cod_max_fee) : null,
        codFreeAboveAmount:
          row.cod_free_above_amount !== null
            ? Number(row.cod_free_above_amount)
            : null,
        codLabel: row.cod_label,
      },
      "Payment pricing config fetched"
    );
  } catch (err) {
    console.error("Admin payment pricing GET error:", err);
    return serverError("Failed to fetch payment pricing config");
  }
}

export async function PUT(request: NextRequest) {
  const auth = await requireAdminPermission(request, ["MANAGE_PRICING", "MANAGE_PRODUCTS", "PRODUCT_EDIT"]);
  if (!auth.ok) return fail(auth.message, auth.status);

  try {
    const body = await request.json().catch(() => null);
    const parsed = pricingSchema.safeParse(body);
    if (!parsed.success) return badRequest("Invalid payment pricing payload");

    const d = parsed.data;
    const existing = await queryOne<RowDataPacket & { id: number }>(
      "SELECT id FROM payment_pricing_configs ORDER BY id DESC LIMIT 1"
    );

    if (existing) {
      await execute(
        `UPDATE payment_pricing_configs
         SET cod_charge_enabled = ?, cod_charge_type = ?, cod_fixed_fee = ?,
             cod_percentage_fee = ?, cod_min_fee = ?, cod_max_fee = ?,
             cod_free_above_amount = ?, cod_label = ?, updated_at = NOW()
         WHERE id = ?`,
        [
          d.codChargeEnabled ? 1 : 0,
          d.codChargeType,
          d.codFixedFee,
          d.codPercentageFee,
          d.codMinFee ?? null,
          d.codMaxFee ?? null,
          d.codFreeAboveAmount ?? null,
          d.codLabel.trim(),
          existing.id,
        ]
      );
    } else {
      await execute(
        `INSERT INTO payment_pricing_configs (
          cod_charge_enabled, cod_charge_type, cod_fixed_fee, cod_percentage_fee,
          cod_min_fee, cod_max_fee, cod_free_above_amount, cod_label, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NOW())`,
        [
          d.codChargeEnabled ? 1 : 0,
          d.codChargeType,
          d.codFixedFee,
          d.codPercentageFee,
          d.codMinFee ?? null,
          d.codMaxFee ?? null,
          d.codFreeAboveAmount ?? null,
          d.codLabel.trim(),
        ]
      );
    }

    return ok(d, "Payment pricing config updated");
  } catch (err) {
    console.error("Admin payment pricing PUT error:", err);
    return serverError("Failed to update payment pricing config");
  }
}
