import { ok, serverError } from "@/lib/api-response";
import { queryOne } from "@/lib/db";
import type { RowDataPacket } from "mysql2/promise";

interface PaymentPricingRow extends RowDataPacket {
  id: number;
  cod_charge_enabled: number;
  cod_charge_type: string;
  cod_fixed_fee: string | number;
  cod_percentage_fee: string | number;
  cod_min_fee: string | number | null;
  cod_max_fee: string | number | null;
  cod_free_above_amount: string | number | null;
  cod_label: string | null;
}

export async function GET() {
  try {
    const row = await queryOne<PaymentPricingRow>(
      "SELECT * FROM payment_pricing_configs ORDER BY id DESC LIMIT 1"
    );

    if (!row) {
      return ok(
        {
          codChargeEnabled: false,
          codChargeType: "FIXED",
          codFixedFee: 0,
          codPercentageFee: 0,
          codMinFee: null,
          codMaxFee: null,
          codFreeAboveAmount: null,
          codLabel: "Cash on Delivery Handling Fee",
        },
        "Default payment pricing config"
      );
    }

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
        codLabel: row.cod_label || "Cash on Delivery Handling Fee",
      },
      "Payment pricing config fetched"
    );
  } catch (err) {
    console.error("Payment pricing public error:", err);
    return serverError("Failed to fetch payment pricing config");
  }
}
