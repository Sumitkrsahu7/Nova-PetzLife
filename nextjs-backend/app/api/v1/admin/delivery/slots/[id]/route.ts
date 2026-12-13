import { NextRequest } from "next/server";
import { z } from "zod";
import { badRequest, fail, notFound, ok, serverError } from "@/lib/api-response";
import { requireAdmin } from "@/lib/auth";
import { execute } from "@/lib/db";

const slotSchema = z.object({
  slotName: z.string().min(1).max(100),
  startTime: z.string().min(4),
  endTime: z.string().min(4),
  maxOrders: z.coerce.number().int().min(1).optional(),
  maxCapacity: z.coerce.number().int().min(1).optional(),
  isActive: z.boolean().optional().default(true),
  availableDays: z.string().max(100).optional().nullable(),
});

export async function PUT(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdmin(request);
  if (!auth.ok) return fail(auth.message, auth.status);

  const { id } = await context.params;
  if (!/^\d+$/.test(id)) return badRequest("Invalid slot ID");

  const body = await request.json().catch(() => null);
  const parsed = slotSchema.safeParse(body);
  if (!parsed.success) return badRequest("Invalid delivery slot payload");

  const d = parsed.data;
  const cap = d.maxOrders || d.maxCapacity || 25;
  try {
    const res = await execute(
      `UPDATE delivery_slots
       SET slot_name = ?, start_time = ?, end_time = ?, max_capacity = ?, is_active = ?, available_days = ?
       WHERE id = ?`,
      [
        d.slotName.trim(),
        d.startTime,
        d.endTime,
        cap,
        d.isActive ? 1 : 0,
        d.availableDays || "Mon,Tue,Wed,Thu,Fri,Sat,Sun",
        Number(id),
      ]
    );
    if (res.affectedRows === 0) return notFound("Delivery slot not found");
    return ok({ id: Number(id), ...d, maxOrders: cap }, "Delivery slot updated");
  } catch (err) {
    console.error("Admin delivery slot PUT error:", err);
    return serverError("Failed to update delivery slot");
  }
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdmin(request);
  if (!auth.ok) return fail(auth.message, auth.status);

  const { id } = await context.params;
  if (!/^\d+$/.test(id)) return badRequest("Invalid slot ID");

  try {
    const res = await execute("DELETE FROM delivery_slots WHERE id = ?", [
      Number(id),
    ]);
    if (res.affectedRows === 0) return notFound("Delivery slot not found");
    return ok(null, "Delivery slot deleted");
  } catch (err) {
    console.error("Admin delivery slot DELETE error:", err);
    return serverError("Failed to delete delivery slot");
  }
}
