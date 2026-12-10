import { NextRequest } from "next/server";
import { z } from "zod";
import { badRequest, fail, notFound, ok, serverError } from "@/lib/api-response";
import { hashPassword, requireSuperAdmin } from "@/lib/auth";
import { execute } from "@/lib/db";

const pwdSchema = z.object({
  newPassword: z.string().min(8, "Password must be at least 8 characters").max(72),
});

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireSuperAdmin(request);
  if (!auth.ok) return fail(auth.message, auth.status);

  const { id } = await context.params;
  if (!/^\d+$/.test(id)) return badRequest("Invalid staff ID");
  const targetId = Number(id);

  const body = await request.json().catch(() => null);
  const parsed = pwdSchema.safeParse(body);
  if (!parsed.success) {
    return badRequest(parsed.error.issues[0]?.message || "Invalid password");
  }

  try {
    const hash = await hashPassword(parsed.data.newPassword);
    const res = await execute(
      "UPDATE users SET password_hash = ?, updated_at = NOW() WHERE id = ?",
      [hash, targetId]
    );
    if (res.affectedRows === 0) return notFound("Staff account not found");
    await execute("DELETE FROM refresh_tokens WHERE user_id = ?", [targetId]);
    return ok({ id: targetId }, "Staff password reset");
  } catch (err) {
    console.error("Admin staff reset-password error:", err);
    return serverError("Failed to reset staff password");
  }
}
