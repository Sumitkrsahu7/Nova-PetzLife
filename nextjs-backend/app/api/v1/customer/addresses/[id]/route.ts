import { NextRequest } from "next/server";
import {
  badRequest,
  notFound,
  ok,
  serverError,
  unauthorized,
} from "@/lib/api-response";
import { resolveCartContext } from "@/lib/cart";
import { execute } from "@/lib/db";

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await resolveCartContext(request);
    if (!ctx.user || ctx.customerId === null) {
      return unauthorized("Authentication required");
    }

    const { id } = await context.params;
    if (!/^\d+$/.test(id)) return badRequest("Invalid address ID");

    const res = await execute(
      "DELETE FROM customer_addresses WHERE id = ? AND customer_id = ?",
      [Number(id), ctx.customerId]
    );
    if (res.affectedRows === 0) return notFound("Address not found");
    return ok(null, "Address deleted");
  } catch (err) {
    console.error("Delete address error:", err);
    return serverError("Failed to delete address");
  }
}
