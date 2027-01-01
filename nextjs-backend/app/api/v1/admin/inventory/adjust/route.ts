import { NextRequest } from "next/server";
import { z } from "zod";
import { badRequest, fail, notFound, ok, serverError } from "@/lib/api-response";
import { requireAdminPermission } from "@/lib/auth";
import { pool } from "@/lib/db";
import type { RowDataPacket } from "mysql2/promise";

const adjustSchema = z.object({
  inventoryId: z.coerce.number().int().positive().optional(),
  productId: z.coerce.number().int().positive().optional(),
  variantId: z.coerce.number().int().positive().optional(),
  direction: z.enum(["INCREASE", "DECREASE"]).optional(),
  quantity: z.unknown().optional(),
  adjustment: z.unknown().optional(),
  quantityAdjustment: z.unknown().optional(),
  newStock: z.coerce.number().int().min(0).optional(),
  minThreshold: z.coerce.number().int().min(0).optional(),
  criticalThreshold: z.coerce.number().int().min(0).optional(),
  reason: z.string().max(255).optional().nullable(),
});

function parseWholeNumber(raw: unknown): number | null {
  if (raw === undefined || raw === null || raw === "") return null;
  if (typeof raw === "number") {
    return Number.isFinite(raw) && Number.isInteger(raw) ? raw : null;
  }
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!/^[+-]?\d+$/.test(trimmed)) return null;
    const n = Number(trimmed);
    return Number.isSafeInteger(n) ? n : null;
  }
  return null;
}

export async function POST(request: NextRequest) {
  const auth = await requireAdminPermission(request, [
    "INVENTORY_EDIT",
    "MANAGE_INVENTORY",
  ]);
  if (!auth.ok) return fail(auth.message, auth.status);

  const body = await request.json().catch(() => null);
  const parsed = adjustSchema.safeParse(body);
  if (!parsed.success) return badRequest("Invalid inventory adjustment payload");

  const d = parsed.data;
  const hasThresholdUpdate =
    d.minThreshold !== undefined || d.criticalThreshold !== undefined;
  const hasStockChangeInput =
    d.direction !== undefined ||
    d.newStock !== undefined ||
    (d.quantity !== undefined && d.quantity !== null && d.quantity !== "") ||
    (d.adjustment !== undefined && d.adjustment !== null && d.adjustment !== "") ||
    (d.quantityAdjustment !== undefined &&
      d.quantityAdjustment !== null &&
      d.quantityAdjustment !== "");

  if (!hasStockChangeInput && !hasThresholdUpdate) {
    return badRequest("Please enter a non-zero whole number for stock adjustment.");
  }

  // Compute signed delta cleanly and validate whole integers when stock changes are requested
  let signedDelta: number | null = null;
  if (hasStockChangeInput) {
    if (d.direction) {
      const qty = parseWholeNumber(d.quantity ?? d.adjustment ?? d.quantityAdjustment);
      if (qty === null || qty <= 0) {
        return badRequest("Please enter a valid whole number greater than 0.");
      }
      signedDelta = d.direction === "DECREASE" ? -qty : qty;
    } else if (d.newStock === undefined) {
      const rawDelta = d.adjustment ?? d.quantityAdjustment ?? d.quantity;
      const delta = parseWholeNumber(rawDelta);
      if (delta === null || delta === 0) {
        return badRequest("Please enter a non-zero whole number for stock adjustment.");
      }
      signedDelta = delta;
    }
  }

  const conn = await pool.getConnection();
  try {
    const [colRows] = await conn.query<RowDataPacket[]>(
      `SELECT COLUMN_NAME
       FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE()
         AND TABLE_NAME = 'inventory'
         AND COLUMN_NAME IN ('critical_stock_threshold', 'expiry_tracking_enabled')`
    );
    const colNames = new Set(colRows.map((c) => String(c.COLUMN_NAME)));
    const hasCriticalThreshold = colNames.has("critical_stock_threshold");
    const hasExpiryTracking = colNames.has("expiry_tracking_enabled");
    const critSelect = hasCriticalThreshold
      ? "COALESCE(critical_stock_threshold, 2) AS critical_stock_threshold"
      : "2 AS critical_stock_threshold";
    const expirySelect = hasExpiryTracking
      ? "COALESCE(expiry_tracking_enabled, 0) AS expiry_tracking_enabled"
      : "0 AS expiry_tracking_enabled";

    await conn.beginTransaction();

    const [rows] = d.inventoryId
      ? await conn.query<RowDataPacket[]>(
          `SELECT id, product_id, variant_id, available_stock, reserved_stock, min_stock_threshold, ${critSelect}, ${expirySelect} FROM inventory WHERE id = ? LIMIT 1 FOR UPDATE`,
          [d.inventoryId]
        )
      : d.variantId
        ? await conn.query<RowDataPacket[]>(
            `SELECT id, product_id, variant_id, available_stock, reserved_stock, min_stock_threshold, ${critSelect}, ${expirySelect} FROM inventory WHERE variant_id = ? LIMIT 1 FOR UPDATE`,
            [d.variantId]
          )
        : d.productId
          ? await conn.query<RowDataPacket[]>(
              `SELECT id, product_id, variant_id, available_stock, reserved_stock, min_stock_threshold, ${critSelect}, ${expirySelect} FROM inventory WHERE product_id = ? AND variant_id IS NULL LIMIT 1 FOR UPDATE`,
              [d.productId]
            )
          : [[] as RowDataPacket[]];

    const row = rows[0];
    if (!row) {
      await conn.rollback();
      return notFound("Inventory record not found");
    }

    const isThresholdOnly = hasThresholdUpdate && !hasStockChangeInput;

    if (Number(row.expiry_tracking_enabled) === 1 && !isThresholdOnly) {
      await conn.rollback();
      return badRequest(
        "Batch/expiry tracking is enabled for this item. Please adjust stock via Batches & Expiry so batch quantities and expiry dates remain accurate."
      );
    }

    const currentStock = Number(row.available_stock || 0);
    const reservedStock = Math.max(0, Number(row.reserved_stock || 0));
    let nextStock = currentStock;

    if (hasStockChangeInput) {
      if (d.newStock !== undefined) {
        nextStock = d.newStock;
        signedDelta = nextStock - currentStock;
      } else if (signedDelta !== null) {
        if (signedDelta < 0) {
          if (currentStock <= 0) {
            await conn.rollback();
            return badRequest("Product is out of stock. No units are available to reduce.");
          }
          if (Math.abs(signedDelta) > currentStock) {
            await conn.rollback();
            return badRequest(
              "Insufficient stock. You cannot reduce more units than are currently available."
            );
          }
        }
        nextStock = currentStock + signedDelta;
      }
    }

    const prevThresh =
      row.min_stock_threshold !== null && row.min_stock_threshold !== undefined
        ? Number(row.min_stock_threshold)
        : 5;
    const prevCrit =
      row.critical_stock_threshold !== null && row.critical_stock_threshold !== undefined
        ? Number(row.critical_stock_threshold)
        : 2;

    const nextThresh = d.minThreshold !== undefined ? d.minThreshold : prevThresh;
    const nextCrit =
      d.criticalThreshold !== undefined
        ? Math.min(nextThresh, d.criticalThreshold)
        : Math.min(nextThresh, prevCrit);

    if (isThresholdOnly) {
      if (hasCriticalThreshold) {
        await conn.execute(
          "UPDATE inventory SET min_stock_threshold = ?, critical_stock_threshold = ?, updated_at = NOW() WHERE id = ?",
          [nextThresh, nextCrit, row.id]
        );
      } else {
        await conn.execute(
          "UPDATE inventory SET min_stock_threshold = ?, updated_at = NOW() WHERE id = ?",
          [nextThresh, row.id]
        );
      }
    } else {
      if (hasCriticalThreshold) {
        await conn.execute(
          "UPDATE inventory SET available_stock = ?, current_stock = ?, min_stock_threshold = ?, critical_stock_threshold = ?, updated_at = NOW() WHERE id = ?",
          [nextStock, nextStock + reservedStock, nextThresh, nextCrit, row.id]
        );
      } else {
        await conn.execute(
          "UPDATE inventory SET available_stock = ?, current_stock = ?, min_stock_threshold = ?, updated_at = NOW() WHERE id = ?",
          [nextStock, nextStock + reservedStock, nextThresh, row.id]
        );
      }
    }

    const directionLabel = (signedDelta ?? 0) >= 0 ? "INCREASE" : "DECREASE";
    const absQty = Math.abs(signedDelta ?? 0);
    const reasonText =
      d.reason?.trim() ||
      (isThresholdOnly ? "Manual threshold update" : "Manual inventory adjustment");

    // Record adjustment in audit_logs using exact table columns
    const ip =
      request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      request.headers.get("x-real-ip") ||
      "127.0.0.1";
    await conn.execute(
      `INSERT INTO audit_logs (entity_name, entity_id, action, changed_by, old_value, new_value, ip_address, created_at)
       VALUES ('INVENTORY', ?, ?, ?, ?, ?, ?, NOW())`,
      [
        Number(row.id),
        isThresholdOnly ? "THRESHOLD_UPDATE" : `STOCK_${directionLabel}`,
        auth.user.email,
        JSON.stringify(
          isThresholdOnly
            ? { minThreshold: prevThresh, criticalThreshold: prevCrit }
            : { availableStock: currentStock }
        ),
        JSON.stringify(
          isThresholdOnly
            ? { minThreshold: nextThresh, criticalThreshold: nextCrit, reason: reasonText }
            : { availableStock: nextStock, direction: directionLabel, quantity: absQty, reason: reasonText }
        ),
        ip,
      ]
    );

    await conn.commit();

    return ok(
      {
        id: Number(row.id),
        productId: Number(row.product_id),
        variantId: row.variant_id !== null && row.variant_id !== undefined ? Number(row.variant_id) : null,
        previousStock: currentStock,
        availableStock: nextStock,
        direction: isThresholdOnly ? "NONE" : directionLabel,
        quantity: absQty,
        minThreshold: nextThresh,
        criticalThreshold: nextCrit,
      },
      isThresholdOnly ? "Inventory thresholds updated" : "Inventory adjusted"
    );
  } catch (err) {
    await conn.rollback().catch(() => {});
    console.error("Admin inventory adjust error:", err);
    return serverError("Failed to adjust inventory");
  } finally {
    conn.release();
  }
}
