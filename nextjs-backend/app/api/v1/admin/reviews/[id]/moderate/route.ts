import { NextRequest } from "next/server";
import { z } from "zod";
import { badRequest, fail, notFound, ok, serverError } from "@/lib/api-response";
import { requireAdmin } from "@/lib/auth";
import { execute, queryOne } from "@/lib/db";
import type { RowDataPacket } from "mysql2/promise";

const modSchema = z.object({
  status: z.enum(["PENDING", "APPROVED", "REJECTED"]),
  adminReply: z.string().max(2000).optional().nullable(),
});

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdmin(request);
  if (!auth.ok) return fail(auth.message, auth.status);

  const { id } = await context.params;
  if (!/^\d+$/.test(id)) return badRequest("Invalid review ID");

  const body = await request.json().catch(() => null);
  const parsed = modSchema.safeParse(body);
  if (!parsed.success) return badRequest("Invalid moderation payload");

  try {
    const res = await execute(
      "UPDATE reviews SET status = ?, admin_reply = COALESCE(?, admin_reply), updated_at = NOW() WHERE id = ?",
      [parsed.data.status, parsed.data.adminReply ?? null, Number(id)]
    );
    if (res.affectedRows === 0) return notFound("Review not found");

    const row = await queryOne<RowDataPacket>(
      "SELECT * FROM reviews WHERE id = ?",
      [Number(id)]
    );
    return ok(
      {
        id: Number(row!.id),
        status: row!.status,
        adminReply: row!.admin_reply,
      },
      "Review moderated"
    );
  } catch (err) {
    console.error("Admin review moderate error:", err);
    return serverError("Failed to moderate review");
  }
}
