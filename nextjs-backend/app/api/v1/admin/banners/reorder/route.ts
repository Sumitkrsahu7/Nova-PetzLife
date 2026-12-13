import { NextRequest } from "next/server";
import { z } from "zod";
import { badRequest, fail, ok, serverError } from "@/lib/api-response";
import { requireAdmin } from "@/lib/auth";
import { execute } from "@/lib/db";

const reorderSchema = z.union([
  z.array(z.coerce.number().int().positive()).min(1),
  z.object({
    orderedIds: z.array(z.coerce.number().int().positive()).min(1),
  }),
]);

export async function PUT(request: NextRequest) {
  const auth = await requireAdmin(request);
  if (!auth.ok) return fail(auth.message, auth.status);

  try {
    const body = await request.json().catch(() => null);
    const parsed = reorderSchema.safeParse(body);
    if (!parsed.success) {
      return badRequest("Invalid banner order payload");
    }

    const orderedIds = Array.isArray(parsed.data)
      ? parsed.data
      : parsed.data.orderedIds;

    for (let i = 0; i < orderedIds.length; i++) {
      await execute(
        "UPDATE hero_banners SET display_order = ?, updated_at = NOW() WHERE id = ?",
        [i + 1, orderedIds[i]]
      );
    }

    return ok({ orderedIds }, "Banner hierarchy updated");
  } catch (err) {
    console.error("Admin banners reorder error:", err);
    return serverError("Failed to reorder banners");
  }
}
