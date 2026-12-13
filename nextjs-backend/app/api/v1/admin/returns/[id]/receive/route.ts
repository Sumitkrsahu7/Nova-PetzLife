import { NextRequest } from "next/server";
import { badRequest, fail, notFound, ok, serverError } from "@/lib/api-response";
import { requireAdmin } from "@/lib/auth";
import { execute } from "@/lib/db";

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdmin(request);
  if (!auth.ok) return fail(auth.message, auth.status);

  const { id } = await context.params;
  if (!/^\d+$/.test(id)) return badRequest("Invalid return ID");

  try {
    const res = await execute(
      "UPDATE return_requests SET status = 'RECEIVED', updated_at = NOW() WHERE id = ?",
      [Number(id)]
    );
    if (res.affectedRows === 0) return notFound("Return request not found");
    return ok({ id: Number(id), status: "RECEIVED" }, "Return marked received");
  } catch (err) {
    console.error("Admin return receive error:", err);
    return serverError("Failed to mark return received");
  }
}
