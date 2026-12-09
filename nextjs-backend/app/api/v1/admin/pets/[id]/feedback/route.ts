import { NextRequest } from "next/server";
import { z } from "zod";
import { badRequest, fail, notFound, ok, serverError } from "@/lib/api-response";
import { requireAdmin } from "@/lib/auth";
import { execute } from "@/lib/db";

const feedbackSchema = z.object({
  feedback: z.string().min(1).max(2000),
});

export async function PUT(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdmin(request);
  if (!auth.ok) return fail(auth.message, auth.status);

  const { id } = await context.params;
  if (!/^\d+$/.test(id)) return badRequest("Invalid pet ID");

  const body = await request.json().catch(() => null);
  const parsed = feedbackSchema.safeParse(body);
  if (!parsed.success) return badRequest("Feedback text is required");

  try {
    const res = await execute(
      "UPDATE pet_profiles SET admin_feedback = ?, admin_feedback_updated_at = NOW(), updated_at = NOW() WHERE id = ?",
      [parsed.data.feedback.trim(), Number(id)]
    );
    if (res.affectedRows === 0) return notFound("Pet not found");
    return ok({ id: Number(id), adminFeedback: parsed.data.feedback.trim() }, "Feedback saved");
  } catch (err) {
    console.error("Admin pet feedback PUT error:", err);
    return serverError("Failed to save pet feedback");
  }
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdmin(request);
  if (!auth.ok) return fail(auth.message, auth.status);

  const { id } = await context.params;
  if (!/^\d+$/.test(id)) return badRequest("Invalid pet ID");

  try {
    const res = await execute(
      "UPDATE pet_profiles SET admin_feedback = NULL, admin_feedback_updated_at = NULL, updated_at = NOW() WHERE id = ?",
      [Number(id)]
    );
    if (res.affectedRows === 0) return notFound("Pet not found");
    return ok(null, "Feedback deleted");
  } catch (err) {
    console.error("Admin pet feedback DELETE error:", err);
    return serverError("Failed to delete pet feedback");
  }
}
