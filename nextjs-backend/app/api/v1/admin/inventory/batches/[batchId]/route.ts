import { NextRequest } from "next/server";
import { z } from "zod";
import { badRequest, fail, notFound, ok, serverError } from "@/lib/api-response";
import { requireAdminPermission } from "@/lib/auth";
import { pool } from "@/lib/db";
import {
  reconcileInventoryFromBatches,
  toUtcDateOnly,
  validateBatchDates,
} from "@/lib/inventory-batches";
import type { RowDataPacket } from "mysql2/promise";

const updateBatchSchema = z.object({
  batchNumber: z.string().trim().min(1).max(100).optional(),
  mfgDate: z.string().nullable().optional(),
  expiryDate: z.string().optional(),
  receivedAt: z.string().nullable().optional(),
  quantity: z.coerce.number().int().min(0).optional(),
  isActive: z.boolean().optional(),
  notes: z.string().max(255).nullable().optional(),
});

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ batchId: string }> }
) {
  const auth = await requireAdminPermission(request, [
    "INVENTORY_EDIT",
    "MANAGE_INVENTORY",
  ]);
  if (!auth.ok) return fail(auth.message, auth.status);

  const { batchId } = await context.params;
  if (!/^\d+$/.test(batchId)) return badRequest("Invalid batch ID");
  const id = Number(batchId);

  const body = await request.json().catch(() => null);
  const parsed = updateBatchSchema.safeParse(body);
  if (!parsed.success) return badRequest("Invalid batch update payload");
  const d = parsed.data;

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [rows] = await conn.query<RowDataPacket[]>(
      "SELECT * FROM inventory_batches WHERE id = ? LIMIT 1 FOR UPDATE",
      [id]
    );
    const existing = rows[0];
    if (!existing) {
      await conn.rollback();
      return notFound("Batch not found");
    }

    const nextMfg =
      d.mfgDate !== undefined
        ? d.mfgDate
        : existing.mfg_date
          ? toUtcDateOnly(existing.mfg_date)
          : null;
    const nextExp =
      d.expiryDate !== undefined
        ? d.expiryDate
        : toUtcDateOnly(existing.expiry_date);

    const dateCheck = validateBatchDates(nextMfg, nextExp);
    if (!dateCheck.ok) {
      await conn.rollback();
      return badRequest(dateCheck.error);
    }

    const nextReceivedAt =
      d.receivedAt !== undefined
        ? d.receivedAt && d.receivedAt.trim() !== ""
          ? toUtcDateOnly(d.receivedAt)
          : null
        : existing.received_at
          ? toUtcDateOnly(existing.received_at)
          : null;

    const nextBatchNumber = d.batchNumber ?? existing.batch_number;
    const nextQuantity = d.quantity ?? Number(existing.quantity);
    const nextActive = d.isActive !== undefined ? (d.isActive ? 1 : 0) : Number(existing.is_active);
    const nextNotes = d.notes !== undefined ? d.notes : existing.notes;
    const variantId =
      existing.variant_id !== null && existing.variant_id !== undefined
        ? Number(existing.variant_id)
        : null;

    await conn.execute(
      `UPDATE inventory_batches
       SET batch_number = ?, mfg_date = ?, received_at = ?, expiry_date = ?,
           quantity = ?, is_active = ?, notes = ?, updated_at = NOW()
       WHERE id = ?`,
      [
        nextBatchNumber,
        dateCheck.mfg,
        nextReceivedAt,
        dateCheck.expiry,
        nextQuantity,
        nextActive,
        nextNotes,
        id,
      ]
    );

    const delta = nextQuantity - Number(existing.quantity);
    await conn.execute(
      `INSERT INTO inventory_transactions
         (product_id, variant_id, transaction_type, quantity, reference_type, reference_id, notes, created_at)
       VALUES (?, ?, 'BATCH_ADJUST', ?, 'INVENTORY_BATCH', ?, ?, NOW())`,
      [
        existing.product_id,
        variantId,
        delta,
        String(id),
        `Batch ${nextBatchNumber} updated by ${auth.user.email} (exp ${dateCheck.expiry})`,
      ]
    );

    const reconciled = await reconcileInventoryFromBatches(
      conn,
      Number(existing.product_id),
      variantId
    );
    await conn.commit();

    return ok(
      {
        id,
        batchNumber: nextBatchNumber,
        mfgDate: dateCheck.mfg,
        receivedAt: nextReceivedAt,
        expiryDate: dateCheck.expiry,
        quantity: nextQuantity,
        isActive: Boolean(nextActive),
        ...reconciled,
      },
      "Inventory batch updated"
    );
  } catch (err) {
    await conn.rollback().catch(() => {});
    console.error("Admin batch PATCH error:", err);
    return serverError("Failed to update inventory batch");
  } finally {
    conn.release();
  }
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ batchId: string }> }
) {
  const auth = await requireAdminPermission(request, [
    "INVENTORY_EDIT",
    "MANAGE_INVENTORY",
  ]);
  if (!auth.ok) return fail(auth.message, auth.status);

  const { batchId } = await context.params;
  if (!/^\d+$/.test(batchId)) return badRequest("Invalid batch ID");
  const id = Number(batchId);

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [rows] = await conn.query<RowDataPacket[]>(
      "SELECT product_id, variant_id, batch_number, quantity, reserved_quantity FROM inventory_batches WHERE id = ? LIMIT 1 FOR UPDATE",
      [id]
    );
    const existing = rows[0];
    if (!existing) {
      await conn.rollback();
      return notFound("Batch not found");
    }

    const [allocRows] = await conn.query<(RowDataPacket & { cnt: number })[]>(
      "SELECT COUNT(*) AS cnt FROM order_item_batch_allocations WHERE batch_id = ?",
      [id]
    );
    if (Number(allocRows[0]?.cnt || 0) > 0 || Number(existing.reserved_quantity || 0) > 0) {
      await conn.rollback();
      return fail(
        "Cannot delete batch because it has existing order allocations or active reservations. Adjust quantity or deactivate it instead.",
        409
      );
    }

    await conn.execute("DELETE FROM inventory_batches WHERE id = ?", [id]);
    await conn.execute(
      `INSERT INTO inventory_transactions
         (product_id, variant_id, transaction_type, quantity, reference_type, reference_id, notes, created_at)
       VALUES (?, ?, 'BATCH_DELETE', ?, 'INVENTORY_BATCH', ?, ?, NOW())`,
      [
        existing.product_id,
        existing.variant_id ?? null,
        -Math.abs(Number(existing.quantity || 0)),
        String(id),
        `Batch ${existing.batch_number} deleted by ${auth.user.email}`,
      ]
    );

    const variantId =
      existing.variant_id !== null && existing.variant_id !== undefined
        ? Number(existing.variant_id)
        : null;
    await reconcileInventoryFromBatches(conn, Number(existing.product_id), variantId);
    await conn.commit();
    return ok(null, "Inventory batch removed");
  } catch (err) {
    await conn.rollback().catch(() => {});
    console.error("Admin batch DELETE error:", err);
    return serverError("Failed to remove inventory batch");
  } finally {
    conn.release();
  }
}
