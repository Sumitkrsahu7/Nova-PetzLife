import { NextRequest } from "next/server";
import { z } from "zod";
import { badRequest, created, fail, ok, serverError } from "@/lib/api-response";
import { requireAdminPermission } from "@/lib/auth";
import { pool, query } from "@/lib/db";
import {
  classifyBatchExpiry,
  reconcileInventoryFromBatches,
  toUtcDateOnly,
  validateBatchDates,
} from "@/lib/inventory-batches";
import type { ResultSetHeader, RowDataPacket } from "mysql2/promise";

const createBatchSchema = z.object({
  productId: z.coerce.number().int().positive(),
  variantId: z.coerce.number().int().positive().nullable().optional(),
  batchNumber: z.string().trim().min(1).max(100),
  mfgDate: z.string().nullable().optional(),
  expiryDate: z.string().min(1),
  receivedAt: z.string().nullable().optional(),
  quantity: z.coerce.number().int().min(0),
  notes: z.string().max(255).nullable().optional(),
});

export async function GET(request: NextRequest) {
  const auth = await requireAdminPermission(request, [
    "INVENTORY_VIEW",
    "INVENTORY_EDIT",
    "MANAGE_INVENTORY",
  ]);
  if (!auth.ok) return fail(auth.message, auth.status);

  try {
    const sp = request.nextUrl.searchParams;
    const productId = sp.get("productId");
    const variantId = sp.get("variantId");
    const filter = (sp.get("filter") || "all").toLowerCase();

    const where: string[] = ["b.is_active = 1", "COALESCE(p.is_archived, 0) = 0"];
    const params: unknown[] = [];

    if (productId && /^\d+$/.test(productId)) {
      where.push("b.product_id = ?");
      params.push(Number(productId));
    }
    if (variantId && /^\d+$/.test(variantId)) {
      where.push("b.variant_id = ?");
      params.push(Number(variantId));
    }

    const rows = await query<RowDataPacket[]>(
      `SELECT b.id, b.product_id, b.variant_id, b.batch_number, b.mfg_date, b.received_at,
              b.expiry_date, b.quantity, COALESCE(b.reserved_quantity, 0) AS reserved_quantity,
              b.is_active, b.notes, b.created_at,
              p.name AS product_name, p.sku,
              pv.variant_name, pv.sku AS variant_sku
       FROM inventory_batches b
       JOIN products p ON p.id = b.product_id
       LEFT JOIN product_variants pv ON pv.id = b.variant_id
       WHERE ${where.join(" AND ")}
       ORDER BY b.expiry_date ASC, b.id ASC`,
      params
    );

    const todayStr = new Date().toISOString().slice(0, 10);
    const mapped = rows
      .map((r) => {
        const expStr = toUtcDateOnly(r.expiry_date) || "";
        const mfgStr = r.mfg_date ? toUtcDateOnly(r.mfg_date) : null;
        const recStr = r.received_at ? toUtcDateOnly(r.received_at) : null;
        const cls = expStr
          ? classifyBatchExpiry(expStr, todayStr)
          : { daysUntilExpiry: 9999, isExpired: false, alertType: "HEALTHY" as const, severity: "INFO" as const };
        return {
          id: Number(r.id),
          productId: Number(r.product_id),
          variantId: r.variant_id !== null && r.variant_id !== undefined ? Number(r.variant_id) : null,
          productName: r.variant_name ? `${r.product_name} (${r.variant_name})` : r.product_name,
          sku: r.variant_sku || r.sku,
          batchNumber: r.batch_number,
          mfgDate: mfgStr,
          receivedAt: recStr,
          expiryDate: expStr,
          quantity: Number(r.quantity || 0),
          reservedQuantity: Number(r.reserved_quantity || 0),
          daysUntilExpiry: cls.daysUntilExpiry,
          isExpired: cls.isExpired,
          expiryStatus: cls.alertType,
          severity: cls.severity,
          notes: r.notes || null,
          createdAt: r.created_at,
        };
      })
      .filter((b) => {
        if (filter === "expired") return b.isExpired && b.quantity > 0;
        if (filter === "expiring") return !b.isExpired && b.daysUntilExpiry <= 90 && b.quantity > 0;
        return true;
      });

    return ok(mapped, "Inventory batches fetched");
  } catch (err) {
    console.error("Admin batches GET error:", err);
    return serverError("Failed to fetch inventory batches");
  }
}

export async function POST(request: NextRequest) {
  const auth = await requireAdminPermission(request, [
    "INVENTORY_EDIT",
    "MANAGE_INVENTORY",
  ]);
  if (!auth.ok) return fail(auth.message, auth.status);

  const body = await request.json().catch(() => null);
  const parsed = createBatchSchema.safeParse(body);
  if (!parsed.success) {
    return badRequest(
      parsed.error.issues[0]?.message || "Invalid batch payload",
      parsed.error.flatten().fieldErrors
    );
  }

  const d = parsed.data;
  const dateCheck = validateBatchDates(d.mfgDate, d.expiryDate);
  if (!dateCheck.ok) {
    return badRequest(dateCheck.error);
  }

  let receivedAt: string | null = null;
  if (d.receivedAt && d.receivedAt.trim() !== "") {
    receivedAt = toUtcDateOnly(d.receivedAt);
    if (!receivedAt) return badRequest("Invalid receivedAt format (expected YYYY-MM-DD)");
  }

  const variantId = d.variantId ?? null;
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    const [invRows] = await conn.query<RowDataPacket[]>(
      `SELECT id FROM inventory WHERE product_id = ? AND ${variantId !== null ? "variant_id = ?" : "variant_id IS NULL"} LIMIT 1 FOR UPDATE`,
      variantId !== null ? [d.productId, variantId] : [d.productId]
    );
    if (invRows.length === 0) {
      await conn.execute(
        `INSERT INTO inventory (product_id, variant_id, current_stock, available_stock, reserved_stock, min_stock_threshold, critical_stock_threshold, expiry_tracking_enabled)
         VALUES (?, ?, 0, 0, 0, 5, 2, 1)`,
        [d.productId, variantId]
      );
    }

    const [dupRows] = await conn.query<RowDataPacket[]>(
      `SELECT id FROM inventory_batches
       WHERE product_id = ? AND ${variantId !== null ? "variant_id = ?" : "variant_id IS NULL"} AND batch_number = ?
       LIMIT 1`,
      variantId !== null ? [d.productId, variantId, d.batchNumber] : [d.productId, d.batchNumber]
    );
    if (dupRows.length > 0) {
      await conn.rollback();
      return fail(`Batch "${d.batchNumber}" already exists for this product/variant`, 409);
    }

    const [insRes] = await conn.execute<ResultSetHeader>(
      `INSERT INTO inventory_batches
         (product_id, variant_id, batch_number, mfg_date, received_at, expiry_date, quantity, reserved_quantity, is_active, notes, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 0, 1, ?, NOW(), NOW())`,
      [
        d.productId,
        variantId,
        d.batchNumber,
        dateCheck.mfg,
        receivedAt,
        dateCheck.expiry,
        d.quantity,
        d.notes || null,
      ]
    );

    await conn.execute(
      `INSERT INTO inventory_transactions
         (product_id, variant_id, transaction_type, quantity, reference_type, reference_id, notes, created_at)
       VALUES (?, ?, 'BATCH_RECEIPT', ?, 'INVENTORY_BATCH', ?, ?, NOW())`,
      [
        d.productId,
        variantId,
        d.quantity,
        String(insRes.insertId),
        `Batch ${d.batchNumber} exp ${dateCheck.expiry} by ${auth.user.email}`,
      ]
    );

    const reconciled = await reconcileInventoryFromBatches(conn, d.productId, variantId);
    await conn.commit();

    return created(
      {
        id: insRes.insertId,
        productId: d.productId,
        variantId,
        batchNumber: d.batchNumber,
        mfgDate: dateCheck.mfg,
        receivedAt,
        expiryDate: dateCheck.expiry,
        quantity: d.quantity,
        ...reconciled,
      },
      "Inventory batch added"
    );
  } catch (err) {
    await conn.rollback().catch(() => {});
    console.error("Admin batch POST error:", err);
    return serverError("Failed to create inventory batch");
  } finally {
    conn.release();
  }
}
