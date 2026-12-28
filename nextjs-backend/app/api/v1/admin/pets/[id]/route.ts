import { NextRequest } from "next/server";
import { badRequest, fail, notFound, ok, serverError } from "@/lib/api-response";
import { requireAdmin } from "@/lib/auth";
import { fetchAdminPetDetailById } from "@/lib/admin-pets";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdmin(request);
  if (!auth.ok) return fail(auth.message, auth.status);

  const { id } = await context.params;
  if (!/^\d+$/.test(id)) return badRequest("Invalid pet ID");

  try {
    const detail = await fetchAdminPetDetailById(Number(id));
    if (!detail) return notFound("Pet not found");
    return ok(detail, "Pet detail fetched");
  } catch (err) {
    console.error("Admin pet detail error:", err);
    return serverError("Failed to fetch pet detail");
  }
}
