import { NextRequest } from "next/server";
import { ok, serverError } from "@/lib/api-response";
import { queryOne } from "@/lib/db";
import { calculateCodFee } from "@/lib/pricing";
import type { RowDataPacket } from "mysql2/promise";

export async function GET(request: NextRequest) {
  try {
    const amount = Math.max(0, Number(request.nextUrl.searchParams.get("amount") || 0));
    const cfg = await queryOne<RowDataPacket>(
      "SELECT * FROM payment_pricing_configs ORDER BY id DESC LIMIT 1"
    );

    const upiDiscountPct = Number(cfg?.upi_discount_percentage || 0);
    const upiDiscount = Number(((amount * upiDiscountPct) / 100).toFixed(2));
    const codFee = cfg
      ? calculateCodFee(amount, {
          codChargeEnabled: Boolean(cfg.cod_charge_enabled ?? 1),
          codChargeType: String(cfg.cod_charge_type || cfg.cod_fee_type || "FIXED"),
          codFixedFee: Number(cfg.cod_fixed_fee ?? cfg.cod_fee_value ?? 0),
          codPercentageFee: Number(cfg.cod_percentage_fee ?? cfg.cod_fee_value ?? 0),
          codMinFee: cfg.cod_min_fee !== null ? Number(cfg.cod_min_fee) : null,
          codMaxFee: cfg.cod_max_fee !== null ? Number(cfg.cod_max_fee) : null,
          codFreeAboveAmount:
            cfg.cod_free_above_amount !== null
              ? Number(cfg.cod_free_above_amount)
              : null,
          codLabel: String(cfg.cod_label || "Cash on Delivery"),
        })
      : 0;

    return ok(
      {
        orderAmount: amount,
        upiDiscount,
        upiPayable: Math.max(0, Number((amount - upiDiscount).toFixed(2))),
        codFee,
        codPayable: Number((amount + codFee).toFixed(2)),
      },
      "Payment pricing preview calculated"
    );
  } catch (err) {
    console.error("Payment pricing preview error:", err);
    return serverError("Failed to calculate payment pricing preview");
  }
}
