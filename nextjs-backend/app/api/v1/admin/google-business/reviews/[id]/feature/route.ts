import { NextRequest } from "next/server";
import { badRequest, fail, notFound, ok, serverError } from "@/lib/api-response";
import { requireAdmin } from "@/lib/auth";
import { execute, queryOne } from "@/lib/db";
import type { RowDataPacket } from "mysql2/promise";

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdmin(request);
  if (!auth.ok) return fail(auth.message, auth.status);

  const { id } = await context.params;
  if (!/^\d+$/.test(id)) return badRequest("Invalid Google review ID");

  const isFeatured =
    request.nextUrl.searchParams.get("isFeatured") === "true" ? 1 : 0;

  try {
    const res = await execute(
      "UPDATE google_reviews SET is_featured = ? WHERE id = ?",
      [isFeatured, Number(id)]
    );
    if (res.affectedRows === 0) return notFound("Google review not found");

    const r = await queryOne<RowDataPacket>(
      "SELECT * FROM google_reviews WHERE id = ?",
      [Number(id)]
    );
    return ok(
      {
        id: Number(r!.id),
        authorName: r!.author_name,
        rating: Number(r!.rating),
        reviewText: r!.review_text || "",
        isFeatured: Boolean(r!.is_featured),
      },
      "Google review featured flag updated"
    );
  } catch (err) {
    console.error("Admin Google review feature PATCH error:", err);
    return serverError("Failed to update Google review");
  }
}
